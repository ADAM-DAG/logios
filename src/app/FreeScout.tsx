import { useState } from "react";
import { Copy, Check, RefreshCw } from "lucide-react";
import { Button } from "@/ui";
import type { HistorySummary } from "@/lib/api";

export function FreeScout({
  history,
  dashboard,
  refresh,
}: {
  history?: HistorySummary | null;
  dashboard: boolean;
  refresh: () => void;
}) {
  const [container, setContainer] = useState("");
  const [copied, setCopied] = useState("");
  const valid = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(container);
  const command =
    "python3 logios.py freescout --container " +
    (valid ? container : "CONTAINER") +
    (dashboard ? " --dashboard-only" : "");
  return (
    <>
      {history && (
        <div className="space-y-1">
          <div>
            {history.total} conversations · {history.messages} messages ·{" "}
            {history.files} {history.files === 1 ? "file" : "files"}
          </div>
          <p className="text-t2">
            Last import {new Date(history.at).toLocaleString()}. Open Mail →
            History to search.
          </p>
          {!!history.missing && (
            <p className="text-warn">
              {history.missing} attachments unavailable
            </p>
          )}
        </div>
      )}
      <p className="text-t2">
        Copy email threads, notes, drafts and local files from a FreeScout
        Docker installation. Logios reads the source without changing it. Keep
        the original and a backup until you’ve checked the copy.
      </p>
      <label>
        FreeScout app container
        <input
          className="mt-1 w-full bg-bg border border-line rounded-md p-2 text-base"
          value={container}
          placeholder="freescout-app-1"
          onChange={(e) => {
            setContainer(e.target.value.trim());
            setCopied("");
          }}
        />
      </label>
      <p className="text-t2">
        Find the app name with <code>docker ps</code>. Run these commands in the
        Logios folder on the same Docker host.
      </p>
      {["Check", "Preview", "Import"].map((name, i) => {
        const line = command + [" --check-source", "", " --apply"][i];
        return (
          <div key={name}>
            <div className="flex items-center justify-between mb-1">
              <span>
                {i + 1}.{" "}
                {
                  [
                    "Check counts and files",
                    "Preview without saving",
                    "Import after checking totals",
                  ][i]
                }
              </span>
              <Button
                disabled={!valid}
                aria-label={"Copy " + name.toLowerCase() + " command"}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(line);
                    setCopied(name);
                  } catch {
                    setCopied("manual");
                  }
                }}
              >
                {copied === name ? <Check size={13} /> : <Copy size={13} />}
                {copied === name ? "Copied" : "Copy"}
              </Button>
            </div>
            <code className="block rounded-md bg-bg border border-line p-2 break-all text-xs leading-relaxed select-all">
              {line}
            </code>
          </div>
        );
      })}
      {copied === "manual" && <p>Select and copy the command above.</p>}
      <p className="text-t2">
        Stop if files are unavailable or counts look wrong. Repeat for updates
        from this same FreeScout instance. Connect the matching inbox separately
        in Mail for new messages and replies.
      </p>
      <Button className="justify-self-start" onClick={refresh}>
        <RefreshCw size={13} />
        Refresh totals
      </Button>
    </>
  );
}
