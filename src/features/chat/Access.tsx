import { useEffect, useState } from "react";
import { Check, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button, Card } from "@/ui";
import { json } from "@/lib/api";
import { useStore } from "@/lib/store";

interface Entry {
  key: string;
  label: string;
  mode: "allow" | "ask" | "block";
  locked?: boolean;
}
interface Policy {
  directMailOnly?: boolean;
  entries: Entry[];
  revision: string | null;
}
const groups = [
  ["Mail", ["read", "draft", "sort"]],
  ["Inboxes", []],
  ["Machines", ["server", "mac"]],
  [
    "Logios",
    [
      "tasks",
      "services",
      "setup",
      "code",
      "note",
      "board",
      "alerts",
      "schedule",
    ],
  ],
] as const;

export function Access() {
  const [policy, set] = useState<Policy>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [saved, mark] = useState("");
  async function load(key?: string, mode?: string) {
    wait(true);
    warn("");
    mark("");
    try {
      set(
        await json<Policy>(
          "/api/chat/access",
          key
            ? {
                method: "PUT",
                body: JSON.stringify({ key, mode, revision: policy?.revision }),
              }
            : {},
        ),
      );
      if (key) {
        mark(key);
        void useStore.getState().refresh();
      }
    } catch {
      warn(
        key
          ? "Couldn’t save. Reload to check the latest permissions."
          : "Chat access unavailable. Check your dashboard version.",
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="grid gap-5 min-w-0 text-sm">
      <div className="flex items-start gap-3">
        <ShieldCheck className="text-t2 mt-0.5 shrink-0" size={18} />
        <p className="text-t2">
          {policy?.directMailOnly
            ? "This preview requires Allow for each action and inbox. Ask first keeps access off until you switch to the native dashboard."
            : "Ask first gives access for one request. Blocking mail or changing it to Ask first stops affected inbox rules."}
        </p>
      </div>
      {error && (
        <div role="alert" className="text-warn">
          {error} <Button onClick={() => void load()}>Reload</Button>
        </div>
      )}
      {!policy && busy && <span role="status">Loading permissions…</span>}
      {policy &&
        groups.map(([title, keys]) => {
          const entries = policy.entries.filter((e) =>
            keys.length
              ? keys.some((k) => k === e.key)
              : e.key.startsWith("account-"),
          );
          if (!entries.length) return null;
          return (
            <section key={title} className="min-w-0">
              <h3 className="font-medium mb-2">{title}</h3>
              <Card flush className="divide-y divide-line">
                {entries.map((e) => (
                  <label
                    key={e.key}
                    className="flex min-w-0 items-center gap-2 py-2 pl-3 pr-2"
                  >
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      {e.label}
                      {e.locked && (
                        <span className="block text-xs text-t2">
                          Enable Gmail consent in Mail first
                        </span>
                      )}
                    </span>
                    {saved === e.key && (
                      <Check size={14} className="text-ok" aria-label="Saved" />
                    )}
                    <select
                      aria-label={e.label}
                      disabled={busy || e.locked}
                      value={e.mode}
                      className="bg-raise-3 text-sm text-t1 px-2 py-1.5 rounded-lg disabled:opacity-60"
                      onChange={(ev) => void load(e.key, ev.target.value)}
                    >
                      <option value="allow">Allow</option>
                      <option value="ask">Ask first</option>
                      <option value="block">Block</option>
                    </select>
                  </label>
                ))}
                {title === "Mail" && (
                  <div className="flex gap-2 items-center p-3 text-t2">
                    <LockKeyhole size={14} />
                    Send or delete<span className="ml-auto">Only you</span>
                  </div>
                )}
              </Card>
              {title === "Machines" && (
                <p className="mt-2 text-xs text-t2">
                  Share Mac stats separately in Settings → Machines &amp; Stats on your Mac.
                </p>
              )}
            </section>
          );
        })}
    </div>
  );
}
