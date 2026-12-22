import { create } from "zustand";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Copy, Mic, Pin, Square, X } from "lucide-react";
import { Button, Card, CardHeader, IconButton } from "@/ui";
import { useStore } from "@/lib/store";
import { settings } from "@/lib/services";

// Keep the unsaved draft across tab changes, but never put recordings or text in browser storage.
const useDraft = create<{ text: string }>(() => ({ text: "" }));
const write = (text: string) => useDraft.setState({ text });
export function Capture() {
  const text = useDraft((s) => s.text);
  const [mode, change] = useState<
    "idle" | "requesting" | "recording" | "transcribing" | "saving"
  >("idle");
  const [seconds, elapsed] = useState(0);
  const [error, warn] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const alive = useRef(true);
  const toast = useStore((s) => s.toast);
  const speech = useStore((s) =>
    s.overview?.services.find((x) => x.id === "speech"),
  );
  const busy = mode !== "idle";
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        if (r.state !== "inactive") r.stop();
        r.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);
  async function transcribe(audio: File) {
    warn("");
    if (audio.size > 15 * 1024 * 1024) {
      warn("Choose a recording under 15 MB.");
      change("idle");
      return;
    }
    change("transcribing");
    try {
      const body = new FormData();
      body.set("file", audio);
      const r = await fetch("/api/transcribe", {
        method: "POST",
        body,
        signal: AbortSignal.timeout(250000),
      });
      const data = await r.json();
      if (!r.ok || !data.text?.trim()) {
        if (alive.current) warn(data.error || "No speech detected. Try again.");
        return;
      }
      write(
        [useDraft.getState().text, data.text.trim()].filter(Boolean).join(" "),
      );
    } catch {
      if (alive.current)
        warn(
          "No transcript received. Check Dictation in Services or try a shorter clip.",
        );
    } finally {
      if (alive.current) change("idle");
    }
  }
  function finish(discard = false) {
    const r = recorder.current;
    if (!r) return;
    if (discard) r.onstop = null;
    if (r.state !== "inactive") r.stop();
    r.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
    change(discard ? "idle" : "transcribing");
  }
  useEffect(() => {
    if (mode !== "recording") return;
    const start = Date.now();
    const timer = setInterval(() => {
      const duration = Math.floor((Date.now() - start) / 1000);
      elapsed(duration);
      if (duration >= 120) finish();
    }, 500);
    return () => clearInterval(timer);
  }, [mode]);
  async function record() {
    change("requesting");
    warn("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      r.ondataavailable = (event) => {
        if (event.data.size) parts.push(event.data);
      };
      r.onerror = () => {
        finish(true);
        warn("Could not record. Try an audio file.");
      };
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        if (!alive.current) return;
        const type = parts[0]?.type || r.mimeType;
        const ext = type.includes("mp4")
          ? "m4a"
          : type.includes("ogg")
            ? "ogg"
            : "webm";
        void transcribe(new File(parts, "note." + ext, { type }));
      };
      recorder.current = r;
      r.start();
      elapsed(0);
      change("recording");
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      change("idle");
      warn("Allow microphone access in your browser or choose an audio file.");
    }
  }
  async function pin() {
    change("saving");
    warn("");
    try {
      const html = text
        .trim()
        .split(/\r?\n/)
        .map(
          (line) =>
            "<p>" +
            line
              .replaceAll("&", "&amp;")
              .replaceAll("<", "&lt;")
              .replaceAll(">", "&gt;") +
            "</p>",
        )
        .join("");
      const r = await fetch("/api/widgets/" + crypto.randomUUID(), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: text.trim().slice(0, 40),
          html,
          size: text.length > 130 ? "large" : "medium",
        }),
      });
      if (!r.ok) throw Error();
      window.dispatchEvent(new Event("widgets-changed"));
      toast("Pinned to Home");
      if (useDraft.getState().text === text) write("");
    } catch {
      warn("Could not pin this note. Check your connection or widget limit.");
    } finally {
      change("idle");
    }
  }
  return (
    <Card role="region" aria-label="Quick note" className="max-sm:p-4">
      <CardHeader
        title="Quick note"
        action={
          text && (
            <IconButton
              label="Clear note"
              disabled={busy}
              onClick={() => {
                const before = text;
                write("");
                warn("");
                toast("Note cleared", () =>
                  write(
                    [before, useDraft.getState().text]
                      .filter(Boolean)
                      .join("\n"),
                  ),
                );
              }}
            >
              <X size={15} />
            </IconButton>
          )
        }
      />
      <textarea
        className="my-3 block w-full min-h-20 max-h-56 resize-y bg-transparent leading-relaxed placeholder:text-t2 max-sm:text-lg"
        rows={3}
        disabled={mode === "saving"}
        aria-label="Quick note text"
        placeholder={
          speech ? "Type or dictate a note…" : "Write a note to pin on Home…"
        }
        value={text}
        onChange={(e) => write(e.target.value)}
      />
      {error && (
        <p role="alert" className="mb-3 text-warn text-sm">
          {error}
        </p>
      )}
      {text.length > 300 && (
        <p className="text-sm mb-3 text-t2">
          Pin up to 300 characters. Copy the full text or shorten the note.
        </p>
      )}
      <div className="flex flex-wrap gap-2 items-center pt-3 border-t border-line">
        <input
          ref={file}
          type="file"
          accept="audio/*"
          aria-label="Note audio file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void transcribe(f);
          }}
        />
        {mode === "recording" ? (
          <>
            <Button size="md" variant="solid" onClick={() => finish()}>
              <Square size={12} fill="currentColor" /> Transcribe
            </Button>
            <span role="status" className="font-mono text-xs text-t2">
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}{" "}
              / 2:00
            </span>
            <Button size="md" variant="ghost" onClick={() => finish(true)}>
              Cancel
            </Button>
          </>
        ) : busy ? (
          <span className="text-t2 text-sm" role="status">
            {mode === "transcribing"
              ? "Transcribing…"
              : mode === "saving"
                ? "Pinning…"
                : "Waiting for microphone…"}
          </span>
        ) : (
          <>
            {speech?.status === "up" ? (
              <>
                {typeof MediaRecorder !== "undefined" &&
                  navigator.mediaDevices && (
                    <Button size="md" onClick={record}>
                      <Mic size={14} />
                      Record
                    </Button>
                  )}
                <IconButton
                  label="Transcribe a file into this note"
                  onClick={() => file.current?.click()}
                >
                  <AudioLines size={17} />
                </IconButton>
              </>
            ) : (
              <Button variant="ghost" onClick={() => settings("speech")}>
                <Mic size={14} />
                {speech ? "Check dictation" : "Set up dictation"}
              </Button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <IconButton
                label="Copy note"
                disabled={!text.trim()}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    toast("Copied");
                  } catch {
                    warn("Select the note and copy it manually.");
                  }
                }}
              >
                <Copy size={15} />
              </IconButton>
              <Button
                size="md"
                variant="solid"
                disabled={!text.trim() || text.length > 300}
                onClick={pin}
              >
                <Pin size={14} />
                Pin
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
