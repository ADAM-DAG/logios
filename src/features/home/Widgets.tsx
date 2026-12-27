import { ArrowUp, Eye, EyeOff, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/ui";

type Widget = { size?: string; id: string; title: string; version: string };
type Layout = { widgets: Widget[]; home: { id: string; size: string }[] };
function Preview({ html, size }: { html: string; size: string }) {
  const [url, setUrl] = useState("");
  const [light, switchLight] = useState(false);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let blob = "";
    const timer = setTimeout(async () => {
      try {
        const r = await fetch("/api/widgets/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            html,
            size,
            scheme: light ? "light" : "dark",
          }),
          signal: abort.signal,
        });
        if (!r.ok) throw Error();
        const data = await r.blob();
        if (abort.signal.aborted) return;
        blob = URL.createObjectURL(data);
        setUrl(blob);
        fail(false);
      } catch {
        if (!abort.signal.aborted) fail(true);
      }
    }, 320);
    return () => {
      clearTimeout(timer);
      abort.abort();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [html, size, light]);
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between text-xs text-t2">
        Preview
        <Button variant="ghost" onClick={() => switchLight(!light)}>
          {light ? <Moon size={14} /> : <Sun size={14} />}
          {light ? "Dark" : "Light"}
        </Button>
      </div>
      {failed ? (
        <span role="alert">Add visible text to preview.</span>
      ) : (
        url && (
          <img
            className="rounded-xl mx-auto max-w-full"
            width={size === "small" ? 170 : 364}
            alt="Widget preview"
            src={url}
          />
        )
      )}
    </div>
  );
}
export function Widgets({ edit = false }: { edit?: boolean }) {
  const [board, set] = useState<Layout>();
  const [current, select] = useState("");
  const [error, warn] = useState("");
  const [busy, working] = useState(false);
  const [title, name] = useState("");
  const [html, content] = useState("");
  const [size, resize] = useState("medium");
  async function request(path = "", method = "GET", body?: object) {
    const res = await fetch("/api/widgets" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error();
    return res.json();
  }
  async function load() {
    try {
      set(await request());
      warn("");
    } catch {
      warn("Could not load widgets.");
    }
  }
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    const refresh = () => void load();
    window.addEventListener("widgets-changed", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("widgets-changed", refresh);
    };
  }, []);
  function reset() {
    select("");
    name("");
    content("");
    resize("medium");
  }
  async function update(id: string, method: string) {
    working(true);
    try {
      if (method === "GET") {
        const widget = await request("/" + id + "/source");
        select(id);
        name(widget.title);
        content(widget.html);
        resize(
          board?.home.find((x) => x.id === id)?.size || widget.size || "medium",
        );
      } else {
        await request("/" + id, method, { title, html, size });
        reset();
        await load();
      }
    } catch {
      warn(
        "Could not update this widget. Include some visible text and try again.",
      );
    } finally {
      working(false);
    }
  }
  async function arrange(w: Widget, move = false) {
    if (!board) return;
    const items = [...board.home];
    const index = items.findIndex((i) => i.id === w.id);
    if (move && index > 0)
      [items[index - 1], items[index]] = [items[index], items[index - 1]];
    else if (index >= 0) items.splice(index, 1);
    else items.push({ id: w.id, size: w.size || "medium" });
    working(true);
    try {
      const result = await fetch("/api/home/widgets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!result.ok) throw Error();
      set(await result.json());
      warn("");
    } catch {
      warn("Could not save your layout. Refresh and try again.");
    } finally {
      working(false);
    }
  }
  const rank = (widget: Widget) => {
    const index = board?.home.findIndex((i) => i.id === widget.id) ?? -1;
    return index < 0 ? Infinity : index;
  };
  if (!edit && !board?.home.length) return null;
  if (!edit)
    return (
      <div className="flex flex-wrap gap-3 items-start">
        {board?.home.map(({ id, size }) => {
          const w = board.widgets.find((x) => x.id === id);
          return (
            w && (
              <img
                className="rounded-2xl max-w-full"
                key={id}
                width={size === "small" ? 170 : 364}
                alt={w.title}
                src={
                  "/api/widgets/" +
                  id +
                  "/image?family=" +
                  size +
                  "&scheme=dark&v=" +
                  w.version
                }
              />
            )
          );
        })}
      </div>
    );
  const field = "rounded-md bg-bg border border-line p-2 w-full text-base";
  return (
    <div className="grid gap-3">
      {board &&
        [...board.widgets]
          .sort((a, b) => rank(a) - rank(b))
          .map((w) => {
            const position = board.home.findIndex((i) => i.id === w.id);
            return (
              <div key={w.id} className="flex items-center gap-2">
                <span className="truncate flex-1">{w.title}</span>
                {position > 0 && (
                  <Button
                    disabled={busy}
                    aria-label={"Move " + w.title + " up"}
                    onClick={() => arrange(w, true)}
                  >
                    <ArrowUp size={14} />
                  </Button>
                )}
                <Button
                  disabled={busy}
                  aria-label={(position >= 0 ? "Hide " : "Show ") + w.title}
                  onClick={() => arrange(w)}
                >
                  {position >= 0 ? <Eye size={14} /> : <EyeOff size={14} />}
                </Button>
                <Button disabled={busy} onClick={() => update(w.id, "GET")}>
                  Edit
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Delete this widget from all devices?"))
                      void update(w.id, "DELETE");
                  }}
                >
                  Delete
                </Button>
              </div>
            );
          })}
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void update(current || crypto.randomUUID(), "PUT");
        }}
      >
        {!html && !current && (
          <div className="flex gap-2 flex-wrap items-center">
            <span className="text-t2">Start with</span>
            <Button
              onClick={() => {
                name("Focus");
                content(
                  "<small>Today</small>\n<h1>Focus</h1>\n<p>Finish the first draft</p>",
                );
              }}
            >
              Focus note
            </Button>
            <Button
              onClick={() => {
                name("Checklist");
                content(
                  "<h2>Checklist</h2>\n<li>Review inbox</li>\n<li>Plan tomorrow</li>",
                );
              }}
            >
              List
            </Button>
          </div>
        )}
        <input
          aria-label="Widget name"
          required
          maxLength={60}
          className={field}
          placeholder="Widget name"
          value={title}
          onChange={(e) => name(e.target.value)}
        />
        <textarea
          className={field + " font-mono"}
          required
          aria-label="Widget text"
          maxLength={16000}
          rows={3}
          value={html}
          onChange={(e) => content(e.target.value)}
          placeholder={"<h1>Focus</h1>\n<p>Finish the first draft</p>"}
        />
        <p className="text-sm text-t2">
          Use plain text or simple tags like h1, p, small and li. Keep it short
          to fit the image.
        </p>
        {html.trim() && <Preview html={html} size={size} />}
        <div className="flex gap-2 items-center flex-wrap">
          <select
            className={field + " flex-1 min-w-24"}
            aria-label="Size"
            value={size}
            onChange={(e) => resize(e.target.value)}
          >
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
          {current && <Button onClick={reset}>Cancel</Button>}
          <Button type="submit" disabled={busy} variant="solid" size="md">
            {current ? "Save widget" : "Add to Home"}
          </Button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
