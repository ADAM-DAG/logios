import { ArrowUpRight, CornerLeftUp } from "lucide-react";
import { useRef } from "react";
import { ago, tokens, when } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { Thread } from "@/lib/types";
import { Button, Sheet, Spinner } from "@/ui";
import { StatusIcon, useMachineName } from "./ThreadRow";

const statusLabel = (t: Thread) =>
  t.settled ? "Settled" : t.status === "waiting" ? "Waiting on you" : t.status === "running" ? "Running" : "Finished";

const since = (ms: number) => {
  const a = ago(ms);
  return a === "now" ? "Just now" : `${a} ago`;
};

/** Detail sheet for one thread. Keeps showing the last thread while it slides out. */
export function ThreadSheet({ id, onOpenChange, onSelect }: { id: string | null; onOpenChange: (open: boolean) => void; onSelect: (id: string) => void }) {
  const threads = useStore((s) => s.threads);
  const settleThreads = useStore((s) => s.settleThreads);
  const toast = useStore((s) => s.toast);
  const live = useStore((s) => s.live);
  const last = useRef<Thread | null>(null);
  const found = id ? threads.find((t) => t.id === id) : undefined;
  if (found) last.current = found;
  const t = last.current;
  const children = t ? threads.filter((c) => c.parentId === t.id) : [];
  const parent = t?.parentId ? threads.find((p) => p.id === t.parentId) : undefined;
  // T3 Code has no remote settle yet: live mode only links out.
  const canSettle = !live && !!t && t.status === "finished" && !t.settled;
  const machine = useMachineName(t?.machine);
  const openLink = live ? t?.url : undefined;

  return (
    <Sheet
      open={!!found}
      onOpenChange={onOpenChange}
      title={t?.title ?? ""}
      width={460}
      footer={
        t &&
        (!live || openLink || canSettle) && (
          <div className="flex items-center gap-2">
            {openLink ? (
              <a
                href={openLink}
                target="_blank"
                rel="noreferrer"
                data-open-t3
                className="inline-flex h-8 items-center gap-2 rounded-md bg-white px-3 text-sm font-medium text-black transition-colors duration-150 hover:bg-white/85 active:scale-[0.96]"
              >
                Open in T3 Code
                <ArrowUpRight size={16} strokeWidth={1.5} />
              </a>
            ) : (
              !live && (
                <Button variant="solid" size="md" data-open-t3 onClick={() => toast("Opens in T3 Code")}>
                  Open in T3 Code
                  <ArrowUpRight size={16} strokeWidth={1.5} />
                </Button>
              )
            )}
            {canSettle && (
              <Button
                size="md"
                data-sheet-settle
                onClick={() => {
                  settleThreads([t.id]);
                  onOpenChange(false);
                }}
              >
                Settle
              </Button>
            )}
          </div>
        )
      }
    >
      {t && (
        <div className="px-5 pb-6 pt-5">
          <div className="flex items-center gap-2.5 text-sm">
            <span className="grid size-4 place-items-center">
              <StatusIcon thread={t} />
            </span>
            <span className="text-t1">{statusLabel(t)}</span>
            {t.note && <span className="text-t2">{t.note}</span>}
          </div>

          {parent && (
            <button
              onClick={() => onSelect(parent.id)}
              className="-mx-2 mt-3 flex h-8 max-w-full items-center gap-2 rounded-md px-2 text-sm text-t3 transition-colors duration-150 hover:bg-hover hover:text-t1"
            >
              <CornerLeftUp size={14} strokeWidth={1.5} className="shrink-0" />
              <span className="shrink-0">Sub-agent of</span>
              <span className="truncate text-t2">{parent.title}</span>
            </button>
          )}

          <dl className="mt-5 grid grid-cols-[112px_minmax(0,1fr)] border-t border-line text-sm">
            <Field label="Project">{t.project}</Field>
            <Field label="Model">{t.model}</Field>
            {machine && <Field label="Machine">{machine}</Field>}
            <Field label="Started">{when(t.startedAt)}</Field>
            <Field label="Last update">{since(t.updatedAt)}</Field>
            <Field label="Tokens">
              <span className="tabular-nums">{tokens(t.tokens)}</span>
            </Field>
            {t.pr !== undefined && <Field label="Pull request">#{t.pr}</Field>}
          </dl>

          {children.length > 0 && (
            <div className="mt-8">
              <div className="mb-1.5 flex h-7 items-center gap-2">
                <h3 className="text-sm font-medium">Sub-agents</h3>
                <span className="text-sm tabular-nums text-t3">{children.length}</span>
              </div>
              {children.map((c) => (
                <button
                  key={c.id}
                  data-thread-id={c.id}
                  onClick={() => onSelect(c.id)}
                  className="-mx-2 flex h-9 w-[calc(100%+16px)] items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors duration-150 hover:bg-hover"
                >
                  <span className="grid size-4 place-items-center">
                    {c.status === "running" ? <Spinner size={10} /> : <StatusIcon thread={c} />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-t2">{c.title}</span>
                  <span className="tabular-nums text-t3">{ago(c.updatedAt)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="flex h-10 items-center border-b border-line text-t3">{label}</dt>
      <dd className="flex h-10 min-w-0 items-center truncate border-b border-line text-t1">{children}</dd>
    </>
  );
}
