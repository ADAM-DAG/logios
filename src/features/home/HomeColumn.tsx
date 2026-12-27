import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical } from "lucide-react";
import { motion } from "motion/react";
import { rise } from "@/lib/motion";
import { Card, IconButton } from "@/ui";

type Layout = { order: string[]; hidden: string[] };

const native = (window as Window & { logiosHomeCards?: Record<string, Layout> })
  .logiosHomeCards;

function readLayout(key: string, column: string): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(saved?.order) && Array.isArray(saved.hidden))
      return saved;
  } catch {
    // A private window may not have persistent storage.
  }
  return native?.[column] ?? { order: [], hidden: [] };
}

// The two dashboard columns are specific to this display. Custom widgets
// have their own shared layout on the server, also used by iPhone.
export function HomeColumn({
  column,
  editing,
  cards,
  children,
}: {
  column: "Main" | "Side";
  editing: boolean;
  cards: Record<string, ReactNode>;
  children?: ReactNode;
}) {
  const key = "hermes.home." + column;
  const [layout, set] = useState(() => readLayout(key, column));
  const [drag, dragging] = useState("");
  const order = [...new Set([...layout.order, ...Object.keys(cards)])];
  const visible = order.filter((id) => Object.hasOwn(cards, id) && cards[id]);
  function save(next: Layout) {
    set(next);
    if (native) {
      window.prompt(
        "Logios Home cards",
        JSON.stringify({ column, layout: next }),
      );
      native[column] = next;
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Keep the new order for this session.
    }
  }
  function move(id: string, target: string) {
    if (!target || target === id) return;
    const items = order.filter((name) => name !== id);
    items.splice(order.indexOf(target), 0, id);
    save({ ...layout, order: items });
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {editing && (
        <Card flush className="divide-y divide-line">
          <h2 className="px-4 py-3 text-sm font-medium">
            {column} cards on this device
          </h2>
          {visible.map((id, i) => {
            const hidden = layout.hidden.includes(id);
            return (
              <div
                key={id}
                className="flex items-center px-3 py-1.5 gap-1 cursor-grab text-sm"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", id);
                  dragging(id);
                }}
                onDragEnd={() => dragging("")}
                onDragOver={(e) => {
                  if (drag) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (drag) {
                    e.preventDefault();
                    move(drag, id);
                    dragging("");
                  }
                }}
              >
                <GripVertical size={15} className="text-t3" />
                <span
                  className={"flex-1 truncate " + (hidden ? "text-t3" : "")}
                >
                  {id}
                </span>
                <IconButton
                  label={"Move " + id + " up"}
                  disabled={!i}
                  className="disabled:opacity-30"
                  onClick={() => move(id, visible[i - 1])}
                >
                  <ArrowUp size={14} />
                </IconButton>
                <IconButton
                  label={"Move " + id + " down"}
                  disabled={i === visible.length - 1}
                  className="disabled:opacity-30"
                  onClick={() => move(id, visible[i + 1])}
                >
                  <ArrowDown size={14} />
                </IconButton>
                <IconButton
                  label={(hidden ? "Show " : "Hide ") + id}
                  onClick={() =>
                    save({
                      order,
                      hidden: hidden
                        ? layout.hidden.filter((name) => name !== id)
                        : [...layout.hidden, id],
                    })
                  }
                >
                  {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
                </IconButton>
              </div>
            );
          })}
        </Card>
      )}
      {children}
      {visible.map(
        (id) =>
          !layout.hidden.includes(id) && (
            <motion.div key={id} variants={rise} className="empty:hidden">
              {cards[id]}
            </motion.div>
          ),
      )}
    </div>
  );
}
