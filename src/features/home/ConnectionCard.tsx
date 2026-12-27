import { ArrowUpRight, ChevronDown, ChevronUp, ClockAlert } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { ConnectionRow } from "@/lib/api";
import { clock, dayLabel } from "@/lib/format";
import { rise } from "@/lib/motion";
import { icons, settings } from "@/lib/services";
import { useStore } from "@/lib/store";
import { Button, Card, CardHeader } from "@/ui";
import { useNow } from "./useNow";

const titles: Record<string, string> = {
  enkrio: "Enkrio",
  restic: "Restic backups",
  kuma: "Uptime Kuma",
  proxmox: "Proxmox VE",
  gitea: "Gitea pull requests",
  github: "Pull requests",
  vikunja: "Upcoming tasks",
  homeassistant: "Home Assistant",
};

function rowValue(row: ConnectionRow, now: number) {
  if (!row.due) return row.value;
  const due = new Date(row.due);
  const today = new Date(now);
  if (due.toDateString() === today.toDateString())
    return "Today · " + clock(row.due);
  today.setDate(today.getDate() + 1);
  if (due.toDateString() === today.toDateString())
    return "Tomorrow · " + clock(row.due);
  return dayLabel(row.due) + " · " + clock(row.due);
}

export function ConnectionCard({ id }: { id: string }) {
  const panel = useStore((s) => s.overview?.panels?.[id]);
  const stale = useStore((s) => s.syncError);
  const [expanded, setExpanded] = useState(false);
  const now = useNow();
  if (!panel) return null;
  const Icon = icons[id] ?? icons.custom;
  const canOpen = (href?: string) =>
    href &&
    (!/^http:\/\/(?:127\.0\.0\.1|[a-z]+-\d+\.localhost):/.test(href) ||
      ["localhost", "127.0.0.1"].includes(location.hostname));
  const short = ["homeassistant", "proxmox"].includes(id) ? 6 : 3;
  const source = panel.name;
  const title = titles[id] ?? source;
  if (panel.shortcut)
    return (
      <motion.div variants={rise}>
        <Card
          flush
          role="region"
          aria-label={title}
          className="flex items-center px-5 gap-3"
        >
          <a
            href={panel.href}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 min-w-0 flex-1 py-4 font-medium"
          >
            <span className="truncate">{title}</span>{" "}
            <ArrowUpRight size={16} className="shrink-0 text-t2" />
          </a>
          <Button
            variant="ghost"
            className="-mr-2"
            aria-label={"Manage " + source}
            onClick={() => settings(id)}
          >
            Manage
          </Button>
        </Card>
      </motion.div>
    );
  return (
    <motion.div variants={rise}>
      <Card flush role="region" aria-label={title} className="overflow-hidden">
        <CardHeader
          title={title}
          className="mx-5 mt-5 mb-2 [&>h2]:truncate"
          action={
            canOpen(panel.href) ? (
              <a
                href={panel.href}
                target="_blank"
                rel="noreferrer"
                aria-label={"Open " + source}
                className="flex items-center gap-1 text-xs text-t2 hover:text-t1 py-2"
              >
                {["github", "vikunja"].includes(id) && source}
                <ArrowUpRight size={15} />
              </a>
            ) : id === "enkrio" ? (
              <a
                href="https://enkrio.com"
                target="_blank"
                rel="noreferrer"
                className="text-xs text-t2 hover:text-t1"
              >
                Enkrio.com ↗
              </a>
            ) : null
          }
        />
        {panel.rows.length === 0 && (
          <p className="px-5 py-3 text-t2">
            {id === "enkrio"
              ? "No open tasks"
              : id === "kuma"
                ? "No published monitors"
                : id === "vikunja"
                  ? "No open tasks with due dates"
                  : "No open pull requests"}
          </p>
        )}
        <ul className="divide-y divide-line">
          {panel.rows.slice(0, expanded ? undefined : short).map((row, i) => {
            const overdue = !!row.due && row.due < now;
            const value = rowValue(row, now);
            const body = (
              <>
                {["github", "gitea", "vikunja", "enkrio"].includes(id) && (
                  <Icon
                    size={17}
                    strokeWidth={1.6}
                    className="shrink-0 text-t2"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className="line-clamp-2 [overflow-wrap:anywhere]"
                    title={row.title}
                  >
                    {row.title}
                  </span>
                  {row.at && (
                    <span className="block text-xs text-t2">
                      {new Date(row.at).toLocaleString()}
                    </span>
                  )}
                  {row.note && (
                    <span className="block truncate text-xs text-t2">
                      {row.note}
                    </span>
                  )}
                  {row.due && (
                    <span
                      className={
                        "mt-0.5 block sm:hidden text-xs tabular-nums " +
                        (overdue ? "text-warn" : "text-t2")
                      }
                    >
                      {overdue && "Overdue · "}
                      {value}
                    </span>
                  )}
                </span>
                <span
                  className={
                    "max-w-[48%] flex items-center gap-1 tabular-nums text-sm " +
                    (row.due ? "max-sm:hidden " : "") +
                    (overdue || row.warning ? "text-warn" : "text-t2")
                  }
                  title={value}
                >
                  {overdue && (
                    <>
                      <ClockAlert size={14} className="shrink-0" />
                      <span className="sr-only">Overdue </span>
                    </>
                  )}
                  <span className="truncate">{value}</span>
                </span>
              </>
            );
            const style = "flex items-center gap-3 px-5 py-3 max-sm:px-4";
            return (
              <li key={row.href || i}>
                {canOpen(row.href) ? (
                  <a
                    href={row.href}
                    target="_blank"
                    rel="noreferrer"
                    className={style + " hover:bg-card-hover"}
                  >
                    {body}
                  </a>
                ) : (
                  <div className={style}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between border-t border-line px-5 py-2 text-xs text-t3">
          <span>
            {stale ? "Last known state" : "Checked"} {clock(panel.checkedAt)}
          </span>
          <div className="flex items-center">
            {panel.rows.length > short && (
              <Button
                className="-mr-2"
                variant="ghost"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? (
                  <>
                    Show less <ChevronUp size={13} />
                  </>
                ) : (
                  <>
                    Show {panel.rows.length - short} more{" "}
                    <ChevronDown size={13} />
                  </>
                )}
              </Button>
            )}
            <Button
              className="-mr-2"
              variant="ghost"
              aria-label={"Manage " + source}
              onClick={() => settings(id)}
            >
              Manage
            </Button>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
