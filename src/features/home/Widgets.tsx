import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  Minus,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AI } from "@/app/Models";
import { json } from "@/lib/api";
import { Button, Card } from "@/ui";
import { SizePicker, WidgetRequest } from "./WidgetRequest";

type Slot = { id: string; size: string };
type Widget = Slot & { title: string; version: string };
type Layout = { widgets: Widget[]; home: Slot[] };

export function Widgets({
  edit,
  creating,
  create,
  close,
  defaults,
  refresh,
}: {
  creating?: boolean;
  create?: () => void;
  edit: boolean;
  close?: () => void;
  defaults?: AI;
  refresh?: () => void;
}) {
  const [board, set] = useState<Layout>();
  const [current, select] = useState<Widget>();
  const [error, warn] = useState("");
  const [busy, working] = useState(false);
  const [drag, dragging] = useState("");
  const generation = useRef(0);
  const form = useRef<HTMLDivElement>(null);
  const editing = !!defaults || !!creating || !!current;
  const arranging = edit && !current;
  useEffect(() => {
    async function load() {
      const n = ++generation.current;
      try {
        const result = await json<Layout>("/api/widgets");
        if (generation.current === n) {
          set(result);
          warn("");
        }
      } catch {
        if (generation.current === n) warn("Could not load widgets.");
      }
    }
    const refresh = () => void load();
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 60000);
    window.addEventListener("widgets-changed", refresh);
    return () => {
      generation.current++;
      clearInterval(timer);
      window.removeEventListener("widgets-changed", refresh);
    };
  }, []);
  useEffect(() => {
    if ((editing && close) || current) {
      form.current?.scrollIntoView({ block: "nearest" });
      form.current?.querySelector("textarea")?.focus({ preventScroll: true });
    }
  }, [editing, current]);
  useEffect(() => {
    select(undefined);
  }, [edit, creating]);
  function finish() {
    select(undefined);
    close?.();
  }
  async function save(items: Slot[], remove?: Widget) {
    if (!board || busy) return;
    if (remove && !confirm("Delete “" + remove.title + "” from all devices?"))
      return;
    working(true);
    warn("");
    generation.current++;
    try {
      const result = remove
        ? await json<Layout>("/api/widgets/" + remove.id, { method: "DELETE" })
        : await json<Layout>("/api/home/widgets", {
            method: "PUT",
            body: JSON.stringify({ items }),
          });
      generation.current++;
      set(result);
      if (current && !result.home.some((slot) => slot.id === current.id))
        select(undefined);
    } catch {
      warn("Could not save your layout. Try again.");
    } finally {
      working(false);
    }
  }
  function move(from: number, to: number) {
    if (!board || from === to || from < 0 || to < 0 || to >= board.home.length)
      return;
    const items = [...board.home];
    const [item] = items.splice(from, 1);
    items.splice(to, 0, item);
    void save(items);
  }
  if (!editing && !edit && !board?.home.length) return null;
  const hidden =
    board?.widgets.filter((w) => !board.home.some((i) => i.id === w.id)) ?? [];
  const controls = (
    <div ref={form} className="grid gap-3 min-w-0">
      <WidgetRequest
        key={current?.id}
        defaults={defaults}
        refresh={refresh}
        widget={current}
        busy={busy}
        working={working}
        saved={finish}
        cancel={current || close ? finish : undefined}
      />
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-3">
      {arranging && create && (
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Home widgets</h2>
          <Button size="md" disabled={busy} onClick={create}>
            <Plus size={14} />
            Add widget
          </Button>
        </div>
      )}
      {editing && (defaults ? controls : <Card>{controls}</Card>)}
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
      {arranging && !!board?.home.length && (
        <p className="text-sm text-t2">
          Drag to reorder. Removing a widget keeps it available to restore.
        </p>
      )}
      {!!board?.home.length && (
        <div className="@container/widgets flex flex-wrap gap-3 items-start">
          {board.home.map(({ id, size }, index) => {
            const w = board.widgets.find((x) => x.id === id);
            if (!w) return null;
            const start = () => select({ ...w, size });
            return (
              <div
                key={id}
                className={
                  "max-w-full grid gap-2 " +
                  (size === "small"
                    ? "w-[170px]"
                    : "w-[364px] @min-[560px]/widgets:max-w-[calc(50%-6px)]") +
                  (drag === id ? " opacity-50" : "")
                }
                draggable={arranging && !busy}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", id);
                  dragging(id);
                }}
                onDragEnd={() => dragging("")}
                onDragOver={(e) => {
                  if (drag) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!drag) return;
                  e.preventDefault();
                  move(
                    board.home.findIndex((w) => w.id === drag),
                    index,
                  );
                  dragging("");
                }}
              >
                <button
                  aria-label={"Edit " + w.title}
                  disabled={busy}
                  onClick={start}
                  className={
                    "relative rounded-2xl overflow-hidden " +
                    (arranging ? "cursor-grab" : "hover:ring-1 ring-line-2")
                  }
                >
                  <img
                    draggable={false}
                    className="w-full"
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
                  {arranging && (
                    <GripVertical
                      size={18}
                      className="absolute top-2 right-2 text-t2"
                    />
                  )}
                </button>
                {arranging && (
                  <>
                    <div className="flex gap-1 items-center flex-wrap">
                      <Button
                        disabled={busy || index === 0}
                        aria-label={"Move " + w.title + " earlier"}
                        onClick={() => move(index, index - 1)}
                      >
                        <ArrowLeft size={14} />
                      </Button>
                      <Button
                        disabled={busy || index === board.home.length - 1}
                        aria-label={"Move " + w.title + " later"}
                        onClick={() => move(index, index + 1)}
                      >
                        <ArrowRight size={14} />
                      </Button>
                      <SizePicker
                        size={size}
                        label={"Size of " + w.title}
                        disabled={busy}
                        change={(value) =>
                          save(
                            board.home.map((x) =>
                              x.id === id ? { id, size: value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button disabled={busy} onClick={start}>
                        <Pencil size={13} />
                        Edit
                      </Button>
                      <Button
                        disabled={busy}
                        aria-label={"Remove " + w.title + " from Home"}
                        onClick={() =>
                          save(board.home.filter((x) => x.id !== id))
                        }
                      >
                        <Minus size={13} />
                        Remove
                      </Button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      {arranging && board && hidden.length > 0 && (
        <div className="grid gap-2 min-w-0">
          <h3 className="text-sm text-t2">Removed from Home</h3>
          {hidden.map((w) => (
            <div className="flex gap-2 items-center" key={w.id}>
              <span className="truncate min-w-0 flex-1 text-sm">{w.title}</span>
              <Button
                disabled={busy}
                aria-label={"Restore " + w.title}
                onClick={() =>
                  save([...board.home, { id: w.id, size: w.size }])
                }
              >
                <Plus size={14} />
                Restore
              </Button>
              <Button
                disabled={busy}
                aria-label={"Delete " + w.title + " everywhere"}
                onClick={() => save([], w)}
              >
                <Trash2 size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
