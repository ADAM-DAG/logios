import { ArrowUp, AudioLines, Loader, ImagePlus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";
import { photoData } from "@/lib/photo";
import { speechForm } from "@/lib/speech";
import { useStore } from "@/lib/store";
import { setupWithAI } from "@/lib/services";
import { inboxPrompts, livePrompts, prompts } from "./bus";
import { send as sendOrQueue } from "./send";

interface SlashCommand {
  name: string;
  label: string;
  /** Sends right away, or fills the composer when `fill` is set. */
  text: string;
  fill?: boolean;
}

const COMMANDS: SlashCommand[] = [
  { name: "triage", label: "Triage inbox", text: prompts.triage },
  { name: "running", label: "What's running", text: prompts.running },
  { name: "settle", label: "Settle finished threads", text: prompts.settle },
  { name: "limits", label: "How much is left", text: prompts.limits },
  { name: "thread", label: "New thread", text: prompts.thread, fill: true },
];

/** Live mode: real prompts for the real agent instead of the canned commands. */
const LIVE_COMMANDS: SlashCommand[] = [
  { name: "setup", label: "Set up Logios with AI", text: "/setup" },
  ...[...inboxPrompts, ...livePrompts].map((p) => ({ name: p.name, label: p.text, text: p.text })),
];

const LINE = 20;
const MAX_LINES = 6;

export interface ComposerHandle {
  focus: () => void;
  fill: (text: string) => void;
}

export const Composer = forwardRef<
  ComposerHandle,
  { phone: boolean; connected?: boolean; offline?: boolean; needsModel: boolean; photoModel?: {id: string; label: string} }
>(function Composer({ phone, connected = true, offline, needsModel, photoModel }, ref) {
  const live = useStore((s) => s.live);
  const speechUp = useStore((s) =>
    s.overview?.services.some((x) => x.id === "speech" && x.status === "up"),
  );
  const commands = live ? LIVE_COMMANDS : COMMANDS;
  const photo = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState("");
  const [readingPhoto, setReadingPhoto] = useState(false);
  const photoAttempt = useRef(0);
  const transcription = useRef<AbortController | null>(null);
  const fresh = useStore((s) => !s.chat.length);
  const missingModel = image ? !photoModel : needsModel;
  const audio = useRef<HTMLInputElement>(null);
  const [converting, setConverting] = useState(false);
  // A new conversation unmounts this composer. Ignore work still finishing for the old one.
  useLayoutEffect(() => () => {
    photoAttempt.current++;
    transcription.current?.abort();
  }, []);

  async function attach(file: File) {
    const attempt = ++photoAttempt.current;
    setReadingPhoto(true);
    try {
      const prepared = await photoData(file);
      if (attempt === photoAttempt.current) setImage(prepared);
    } catch (error) {
      if (attempt === photoAttempt.current) {
        useStore.getState().toast(error instanceof Error && !(error instanceof DOMException)
          ? error.message : "Couldn’t load the photo. Choose it again.");
      }
    } finally {
      if (attempt === photoAttempt.current) setReadingPhoto(false);
    }
  }

  async function transcribe(file: File) {
    transcription.current?.abort();
    const controller = new AbortController();
    transcription.current = controller;
    setConverting(true);
    try {
      const r = await fetch("/api/transcribe", {
        method: "POST", body: speechForm(file), signal: controller.signal,
      });
      const result = await r.json();
      if (!r.ok || typeof result.text !== "string") throw Error(result.error || "Couldn’t transcribe this recording.");
      if (!controller.signal.aborted) setValue((v) => [v, result.text].filter(Boolean).join(" "));
    } catch (e) {
      if (!controller.signal.aborted) useStore.getState().toast((e as Error).message);
    } finally {
      if (!controller.signal.aborted) {
        transcription.current = null;
        setConverting(false);
      }
    }
  }
  const [value, setValue] = useState("");
  const [active, setActive] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const menuId = useId();

  const focusEnd = () => {
    const el = area.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  };

  useImperativeHandle(ref, () => ({
    focus: focusEnd,
    fill: (text) => {
      setValue(text);
      requestAnimationFrame(focusEnd);
    },
  }));

  // Grow with the text, one to six lines.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, LINE * MAX_LINES)}px`;
  }, [value, phone]);

  const slash = /^\/(\S*)$/.exec(value);
  const matches = useMemo(
    () =>
      slash
        ? commands.filter((c) => c.name.startsWith(slash[1].toLowerCase()))
        : [],
    [slash?.[1], commands],
  );
  const menuOpen = !!slash && matches.length > 0 && !menuDismissed;

  useEffect(() => {
    setActive(0);
    if (!value.startsWith("/")) setMenuDismissed(false);
  }, [slash?.[1], value.startsWith("/")]);

  const setup = (text: string) =>
    setupWithAI({
      model: useStore.getState().model,
      goal: text.trim().replace(/^\/setup(?:\s+|$)/i, ""),
    });
  const send = (text = value) => {
    if (readingPhoto || converting) return;
    if (live && connected && !image && /^\/setup(?:\s|$)/i.test(text.trim())) {
      setup(text);
      return;
    }
    if (missingModel) {
      useStore.getState().toast("Choose a model in AI defaults before sending.");
      return;
    }
    if (offline) {
      useStore.getState().toast("Connect a chat service before sending.");
      return;
    }
    if (!text.trim() && !image) return;
    // While Hermes is still replying this queues and goes out as the next turn.
    sendOrQueue(
      text.trim() || "Describe this image.",
      image ? [image] : undefined,
      image ? photoModel?.id : undefined,
    );
    setImage("");
    setValue("");
  };

  const run = (c: SlashCommand) => {
    if (c.fill) {
      setValue(c.text);
      requestAnimationFrame(focusEnd);
    } else {
      send(c.text);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setActive((i) => (i + d + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        run(matches[active] ?? matches[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMenuDismissed(true);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
      return;
    }
    if (e.key === "ArrowUp" && value === "") {
      const chat = useStore.getState().chat;
      const last = [...chat].reverse().find((m) => m.role === "me");
      const text = last?.request?.kind === "text" && last.parts.find((p) => p.type === "text");
      if (text && text.type === "text") {
        e.preventDefault();
        setValue(text.text);
        requestAnimationFrame(focusEnd);
      }
    }
  };

  const empty = readingPhoto || converting || offline || missingModel || (!image && value.trim() === "");

  return (
    <div className="relative px-3 pb-3 pt-2 max-sm:pb-2">
      {live && connected && !image && !readingPhoto && !converting && (fresh || /setup|install|connect/i.test(value)) && (
        <button type="button" className="mb-2 rounded-lg bg-card border border-line px-3 py-1.5 text-sm text-t1 hover:bg-card-hover" onClick={() => setup(value)}>
          {value.trim() ? "Use this for setup" : "Set up Logios with AI"}
        </button>
      )}
      {image && (
        <p className="text-xs text-t2 mb-2">
          {photoModel ? "Photo · " + photoModel.label : "Choose a photo model in AI defaults."}
        </p>
      )}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id={menuId}
            role="listbox"
            aria-label="Commands"
            data-slash-menu
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: spring.snappy }}
            exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
            className="absolute inset-x-3 bottom-full z-10 origin-bottom overflow-hidden rounded-xl bg-raise-2 p-1 shadow-pop"
          >
            {matches.map((c, i) => (
              <button
                key={c.name}
                type="button"
                role="option"
                id={`${menuId}-${c.name}`}
                aria-selected={i === active}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setActive(i)}
                onClick={() => run(c)}
                data-slash={c.name}
                className="relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm max-sm:h-11"
              >
                {i === active && (
                  <motion.span
                    layoutId={`${menuId}-sel`}
                    className="absolute inset-0 rounded-lg bg-fill"
                    transition={spring.snappy}
                  />
                )}
                <span className="relative w-16 font-mono text-xs text-t2">
                  /{c.name}
                </span>
                <span
                  className={cn(
                    "relative flex-1 truncate",
                    i === active ? "text-t1" : "text-t2",
                  )}
                >
                  {c.label}
                </span>
                {c.fill && (
                  <span className="relative text-xs text-t4">fills</span>
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className="flex items-end gap-2 rounded-xl border border-line bg-raise-2 py-[5px] pl-3.5 pr-[5px] transition-colors duration-150 focus-within:border-line-2"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            focusEnd();
          }
        }}
      >
        <input
          type="file"
          ref={photo}
          hidden
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void attach(file);
          }}
        />
        {connected && (
          <button
            type="button"
            className="p-1 text-t2"
            disabled={readingPhoto}
            aria-label={image ? "Remove photo" : "Attach photo"}
            title={image ? "Remove photo" : "Attach photo"}
            onClick={() => (image ? setImage("") : photo.current?.click())}
          >
            {readingPhoto ? <Loader size={16} className="animate-spin" /> : image ? (
              <span className="relative block">
                <img
                  alt=""
                  className="size-8 rounded-md object-cover"
                  src={image}
                />
                <X
                  size={14}
                  className="absolute -right-1 -top-1 rounded-full bg-card"
                />
              </span>
            ) : (
              <ImagePlus size={16} />
            )}
          </button>
        )}
        <input
          ref={audio}
          type="file"
          hidden
          accept="audio/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void transcribe(file);
            e.target.value = "";
          }}
        />
        {(speechUp || converting) && (
          <button
            type="button"
            disabled={converting}
            aria-label="Transcribe audio file"
            title="Transcribe audio file"
            className="p-2 text-t2"
            onClick={() => audio.current?.click()}
          >
            {converting ? (
              <Loader size={16} className="animate-spin" />
            ) : (
              <AudioLines size={16} />
            )}
          </button>
        )}
        <textarea
          ref={area}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={
            !connected
              ? "Connect a model in Settings"
              : offline
                ? "Chat unavailable"
                : missingModel
                  ? "Choose a model to send"
                  : "Write a message"
          }
          aria-label="Message Logios"
          aria-autocomplete="list"
          aria-controls={menuOpen ? menuId : undefined}
          aria-activedescendant={
            menuOpen ? `${menuId}-${matches[active]?.name}` : undefined
          }
          data-composer
          enterKeyHint="send"
          style={{ lineHeight: `${LINE}px` }}
          className="my-[5px] max-h-[120px] focus-visible:outline-none min-w-0 flex-1 resize-none bg-transparent text-base text-t1 placeholder:text-t3 max-sm:text-lg"
        />
        <motion.button
          type="button"
          aria-label="Send"
          disabled={empty}
          onClick={() => {
            send();
            if (!phone) focusEnd();
          }}
          whileTap={empty ? undefined : { scale: 0.86 }}
          transition={spring.snappy}
          data-send
          className={cn(
            "grid size-[30px] shrink-0 place-items-center rounded-full transition-colors duration-150 max-sm:size-9",
            empty ? "bg-fill text-t4" : "bg-white text-black hover:bg-white/85",
          )}
        >
          <ArrowUp size={16} strokeWidth={2} />
        </motion.button>
      </div>
    </div>
  );
});
