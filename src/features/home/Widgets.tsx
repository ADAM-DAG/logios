import { useEffect, useState } from "react";
import { Button } from "@/ui";

type Widget = { id: string; title: string; version: string };
type Layout = { widgets: Widget[]; home: { id: string; size: string }[] };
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
    return () => clearInterval(timer);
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
        resize(board?.home.find((x) => x.id === id)?.size || "medium");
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
  if (!edit)
    return (
      <>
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
      </>
    );
  const field = "rounded-md bg-bg border border-line p-2 w-full text-base";
  return (
    <div className="grid gap-3">
      {board?.widgets.map((w) => (
        <div key={w.id} className="flex items-center gap-2">
          <span className="truncate flex-1">{w.title}</span>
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
      ))}
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void update(current || crypto.randomUUID(), "PUT");
        }}
      >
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
        <div className="flex gap-2 items-center">
          <select
            className={field}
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
