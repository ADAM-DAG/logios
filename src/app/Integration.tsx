import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Copy } from "lucide-react";
import { PluginTemplate } from "./PluginTemplate";
import { Button } from "@/ui";
import { icons, dashboardBeta, selectedSection } from "@/lib/services";

type Field = {
  key: string;
  label: string;
  type: string;
  required: boolean;
  placeholder?: string;
  options?: Record<string, string>;
  default?: string | number;
  min?: number;
  max?: number;
  modes?: string[];
  whenAuth?: boolean;
};
export type IntegrationItem = {
  id: string;
  name: string;
  status: "unknown" | "up" | "down";
  detail: string;
  partial?: boolean;
  target?: Record<string, string>;
  shortcut?: boolean;
  installed?: { url?: string; latest?: number; volumes?: number };
  paused?: boolean;
  form?: {
    name: string;
    detail: string;
    category: string;
    guide: string;
    fields: Field[];
  };
};
const field =
  "w-full min-w-0 bg-bg border border-line rounded-md px-3 py-2 text-base text-t1 placeholder:text-t3";
function Fields({
  item,
  onShortcut,
  replace,
  preview,
  save,
}: {
  item: IntegrationItem;
  replace?: string;
  onShortcut: (value: boolean) => void;
  save: (path: string, body: object, method: string) => Promise<unknown>;
  preview: boolean;
}) {
  const form = item.form!;
  const [mode, setMode] = useState(item.target?.mode ?? "link");
  const isShortcut = form.category === "Custom" && mode === "link";
  useEffect(() => onShortcut(isShortcut), [isShortcut, onShortcut]);
  const [auth, setAuth] = useState(item.target?.auth ?? "none");
  const [copied, setCopied] = useState(false);
  const [paths, setPaths] = useState<string[]>([]);
  const [finding, setFinding] = useState(false);
  const [issue, setIssue] = useState("");
  const mapping = useRef<HTMLTextAreaElement>(null);
  const [manual, setManual] = useState(false);
  const [latest, setLatest] = useState("");
  const [invalid, setInvalid] = useState(false);
  const options = preview
    ? " --preview" + (location.port ? " --port " + location.port : "")
    : "";
  const instructions = dashboardBeta
    ? "Walk me through connecting " +
      item.id +
      " in Settings. Let me enter credentials privately, then help me verify the connection."
    : "Configure " +
      item.id +
      " in my Logios " +
      (preview ? "local preview" : "Docker installation") +
      ". Read AGENTS.md, then run python3 logios.py agent services catalog " +
      item.id +
      ". Use agent services list" +
      options +
      " to verify the target. " +
      (preview
        ? "Use --preview with the correct local port."
        : "Use --ssh and --instance on every command when applicable.") +
      " Get credentials from a private file or secret manager, never chat. Pipe JSON to test and then save " +
      item.id +
      (replace ? " --replace " + replace : "") +
      ". Verify with list. Do not change other connections.";
  return (
    <>
      {item.id === "enkrio" && (
        <a
          className="flex items-center gap-1 text-sm font-medium w-fit"
          href="https://enkrio.com"
          target="_blank"
          rel="noreferrer"
        >
          Explore Enkrio <ArrowUpRight size={14} />
        </a>
      )}
      {item.installed?.url &&
        (["localhost", "127.0.0.1"].includes(location.hostname) ? (
          <a
            href={item.installed.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-sm font-medium w-fit"
          >
            Open installed {item.name} <ArrowUpRight size={14} />
          </a>
        ) : (
          <p className="text-sm text-t2">
            Open the installed app on the server or through the Logios SSH
            tunnel.
          </p>
        ))}
      {item.id === "restic" && item.installed && (
        <p className="text-sm text-t2">
          {item.installed.latest
            ? (item.installed.volumes
                ? "Last stack backup · "
                : "Previous backup covered the dashboard only · ") +
              new Date(item.installed.latest).toLocaleString() +
              ". "
            : ""}
          Choose Back up stack in setup to save all managed volumes and
          settings. Services stop during the backup. The form below tracks a
          separate job.
        </p>
      )}
      <p className="text-sm text-t2">{form.guide}</p>
      {form.fields
        .filter(
          (f) =>
            (!f.modes || f.modes.includes(mode)) &&
            (!f.whenAuth || auth !== "none"),
        )
        .map((f) => {
          const attrs = {
            name: f.key,
            required: f.required,
            defaultValue:
              item.target?.[f.key] ??
              (f.key === "url" && item.installed?.url
                ? item.installed.url +
                  (item.id === "kuma" ? "/status/home" : "")
                : f.default),
            placeholder: f.placeholder,
            className: field,
            "aria-label": f.key === "secret" ? "Credential" : f.label,
          };
          return (
            <label key={f.key} className="grid gap-1.5 min-w-0 text-sm text-t2">
              {f.label}
              {f.type === "select" ? (
                <select
                  {...attrs}
                  defaultValue={undefined}
                  value={f.key === "mode" ? mode : auth}
                  onChange={(e) =>
                    f.key === "mode"
                      ? setMode(e.target.value)
                      : setAuth(e.target.value)
                  }
                >
                  {Object.entries(f.options!).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              ) : f.type === "textarea" ? (
                <textarea
                  {...attrs}
                  ref={f.key === "fields" ? mapping : undefined}
                  rows={2}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              ) : (
                <input
                  {...attrs}
                  min={f.min}
                  max={f.max}
                  type={f.type}
                  autoComplete={f.type === "password" ? "new-password" : "off"}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              )}
            </label>
          );
        })}
      {isShortcut && (
        <p className="text-sm text-t2">
          Only the address is checked. Logios won’t contact this service.
        </p>
      )}
      {mode === "json" && (
        <div className="grid gap-2 min-w-0">
          <div className="flex items-center gap-3">
            <Button
              disabled={finding}
              type="button"
              onClick={async (e) => {
                const form = e.currentTarget.form;
                if (!form || finding) return;
                setFinding(true);
                setIssue("");
                setPaths([]);
                const body = Object.fromEntries(new FormData(form));
                try {
                  const result = (await save(
                    "services/discover",
                    body,
                    "POST",
                  )) as { paths: string[] };
                  setPaths(result.paths);
                } catch (err) {
                  setIssue((err as Error).message);
                } finally {
                  setFinding(false);
                }
              }}
            >
              {finding ? "Checking…" : "Find fields"}
            </Button>
            <p className="text-xs text-t2">
              Choose up to six values to show on Home.
            </p>
          </div>
          {issue && (
            <p className="text-sm text-warn" role="alert">
              {issue}
            </p>
          )}
          {paths.length > 0 && (
            <div
              className="flex gap-1 flex-wrap max-h-40 overflow-auto"
              aria-label="Available fields"
            >
              {paths.map((path) => (
                <button
                  key={path}
                  type="button"
                  className="border border-line rounded-md text-xs px-2 py-1.5 hover:bg-card-hover max-w-full truncate"
                  onClick={() => {
                    const area = mapping.current;
                    if (!area) return;
                    const lines = area.value
                      .trim()
                      .split(/\r?\n/)
                      .filter(Boolean);
                    const label = path.split(".").at(-1)!.replace(/[_-]/g, " ");
                    if (
                      lines.some((line) => line.split("=")[1]?.trim() === path)
                    )
                      return;
                    if (lines.length >= 6) {
                      setIssue("Remove a line before adding another value.");
                      return;
                    }
                    area.value = [
                      ...lines,
                      label[0].toUpperCase() + label.slice(1) + " = " + path,
                    ].join("\n");
                    setIssue("");
                    area.focus();
                  }}
                >
                  {path}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {item.id === "restic" && (
        <>
          <code className="block rounded-md bg-bg p-3 break-words text-xs">
            restic snapshots --latest 1 --json
            {!dashboardBeta &&
              " | python3 logios.py agent services report restic" + options}
          </code>
          <label className="grid gap-1 text-sm text-t2">
            {dashboardBeta
              ? "Import the saved JSON file"
              : "Or import a snapshot list now"}
            <input
              type="file"
              accept=".json,application/json"
              className="max-w-full text-xs"
              onChange={async (e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                input.setCustomValidity(file ? "Reading snapshot list…" : "");
                setLatest("");
                setInvalid(false);
                if (!file) return;
                try {
                  if (file.size > 8388608) throw Error();
                  const list = JSON.parse(await file.text());
                  if (input.files?.[0] !== file) return;
                  if (
                    !Array.isArray(list) ||
                    list.some(
                      (s) =>
                        typeof s?.time !== "string" ||
                        !/(Z|[+-]\d{2}:\d{2})$/.test(s.time),
                    )
                  )
                    throw Error();
                  const at = list.reduce(
                    (n: number, s: { time: string }) =>
                      Math.max(n, Date.parse(s.time)),
                    0,
                  );
                  if (
                    !Number.isFinite(at) ||
                    at <= 0 ||
                    at > Date.now() + 300000
                  )
                    throw Error();
                  input.setCustomValidity("");
                  setLatest(String(at));
                } catch {
                  if (input.files?.[0] !== file) return;
                  input.setCustomValidity("Choose a valid snapshot list.");
                  setInvalid(true);
                }
              }}
            />
          </label>
          {invalid && (
            <p role="alert" className="text-warn">
              Choose a valid Restic snapshots JSON file.
            </p>
          )}
          {latest && (
            <>
              <input type="hidden" name="latest" value={latest} />
              <p className="text-sm">
                Latest snapshot · {new Date(+latest).toLocaleString()}
              </p>
            </>
          )}
        </>
      )}
      <button
        type="button"
        className="flex items-center gap-1.5 text-xs text-t2 hover:text-t1 w-fit py-1"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(instructions);
            setCopied(true);
          } catch {
            setManual(true);
          }
        }}
      >
        <Copy size={13} />
        {copied ? "Instructions copied" : "Copy agent instructions"}
      </button>
      {manual && (
        <textarea
          readOnly
          value={instructions}
          className={field}
          onFocus={(e) => e.target.select()}
        />
      )}
    </>
  );
}

export function Integration({
  item,
  items,
  preview,
  adding,
  refresh,
  save,
}: {
  item: IntegrationItem;
  items: IntegrationItem[];
  preview: boolean;
  adding: number;
  refresh: (reset: boolean) => void;
  save: (path: string, body: object, method: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(() => selectedSection() === item.id);
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [template, setTemplate] = useState<{ values?: Record<string, string>; count: number }>({ count: 0 });
  const [shortcut, setShortcut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const Icon = icons[item.id] ?? icons.custom;
  const connected = item.status !== "unknown" || !!item.paused;
  const choice =
    items.find(
      (i) => i.id === next && !i.paused && i.status === "unknown" && i.form,
    ) ?? item;
  const replacing = choice !== item;
  useEffect(() => {
    if (item.id === "custom" && adding) setOpen(true);
  }, [adding, item.id]);
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: "nearest" });
  }, [open, choice.id, adding]);
  async function commit(form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (form) {
        const data = Object.fromEntries(new FormData(form));
        await save(
          "services/" + choice.id + (replacing ? "?replace=" + item.id : ""),
          data,
          "PUT",
        );
      } else await save("services/" + item.id, {}, "DELETE");
      setTemplate({ count: 0 });
      setOpen(false);
      setNext("");

      refresh(replacing || item.id === "custom");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div id={"setting-" + item.id} ref={ref} className="scroll-mb-24">
      <button
        className="flex items-center px-4 py-4 gap-3 w-full text-left hover:bg-card-hover"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon size={19} className="text-t2 shrink-0" strokeWidth={1.6} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium truncate">{item.name}</span>
          <span className="block text-xs text-t2 truncate">{item.detail}</span>
        </span>
        <span className="flex items-center gap-2 text-xs text-t2">
          {connected && !item.shortcut && !item.paused && (
            <span
              className={
                "size-1.5 rounded-full " +
                (item.status === "down" || item.partial ? "bg-warn" : "bg-ok")
              }
            />
          )}
          {item.paused
            ? "Paused"
            : item.shortcut
              ? "Shortcut"
              : item.status === "down"
                ? "Offline"
                : item.partial
                  ? "Partial"
                  : connected
                    ? "Connected"
                    : item.installed
                      ? "Installed"
                      : item.id === "custom"
                        ? "Add"
                        : "Connect"}
          <ChevronRight className={open ? "rotate-90" : ""} size={14} />
        </span>
      </button>
      {open && (
        <form
          className="grid grid-cols-1 gap-3 px-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            void commit(e.currentTarget);
          }}
        >
          {connected && (
            <label className="grid gap-1 text-sm text-t2">
              Provider
              <select
                className={field}
                aria-label="Provider"
                disabled={busy}
                value={replacing ? next : ""}
                onChange={(e) => {
                  setNext(e.target.value);
                  setError("");
                }}
              >
                <option value="">{item.form!.name}</option>
                {items
                  .filter((i) => i.form && !i.paused && i.status === "unknown")
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      Replace with {i.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {replacing && (
            <p className="text-sm text-warn">
              {item.name} stays connected until you save {choice.name}. Its
              saved connection will then be removed.
            </p>
          )}
          {!replacing && (item.status === "down" || item.paused) && (
            <p className="text-sm text-warn">{item.detail}</p>
          )}
          {!replacing && choice.form?.category === "Custom" && (
            <PluginTemplate
              saved={connected ? choice.target : undefined}
              load={(values) => {
                setError("");
                setTemplate((previous) => ({ values, count: previous.count + 1 }));
              }}
            />
          )}
          <Fields
            key={choice.id + ":" + template.count}
            onShortcut={setShortcut}
            item={template.values ? { ...choice, target: template.values } : choice}
            preview={preview}
            save={save}
            replace={replacing ? item.id : undefined}
          />
          {error && (
            <p role="alert" className="text-warn text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="solid" size="md" disabled={busy}>
              {busy
                ? "Checking…"
                : replacing
                  ? shortcut
                    ? "Replace with shortcut"
                    : "Test and replace"
                  : choice.id === "restic"
                    ? "Save Restic"
                    : shortcut
                      ? "Save shortcut"
                      : "Test and save"}
            </Button>
            {connected && !replacing && (
              <Button
                size="md"
                disabled={busy}
                onClick={() => {
                  if (confirm("Disconnect " + item.name + "?")) void commit();
                }}
              >
                Disconnect
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
