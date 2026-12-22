import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { rise } from "@/lib/motion";
import type { Machine } from "@/lib/types";
import { Card, CardHeader, Tip } from "@/ui";
import { agoText, exact } from "./fmt";
import { CopyIp, DeviceIcon, Dot } from "./parts";

const COLS =
  "grid grid-cols-[16px_minmax(0,220px)_100px_minmax(0,1fr)_128px_72px] items-center gap-x-4 max-sm:grid-cols-[16px_minmax(0,1fr)_auto] max-sm:gap-x-3";

/** Phones and old devices on the tailnet: one dense row each, online first. */
export function OtherDevices({ machines, now }: { machines: Machine[]; now: number }) {
  const list = [...machines].sort(
    (a, b) => Number(b.online) - Number(a.online) || (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || a.name.localeCompare(b.name),
  );
  const online = list.filter((m) => m.online).length;
  return (
    <motion.div variants={rise}>
      <Card flush className="pb-1.5">
        <CardHeader title="Other devices" count={`${online} of ${list.length} online`} className="px-5 pb-2 pt-4" />
        <div role="table" aria-label="Other devices">
          {list.map((m) => (
            <div
              key={m.id}
              role="row"
              data-device-id={m.id}
              className={cn(COLS, "h-10 px-5 text-sm transition-colors duration-150 hover:bg-card-hover")}
            >
              <span role="cell" className="grid place-items-center">
                <DeviceIcon kind={m.kind} className={m.online ? "text-t3" : "text-t4"} />
              </span>
              <span role="cell" className={cn("truncate", m.online ? "text-t1" : "text-t2")}>
                {m.name}
              </span>
              <span role="cell" className="truncate text-t3 max-sm:hidden">
                {m.os}
              </span>
              <span role="cell" className="flex min-w-0 items-center gap-2 max-sm:justify-end">
                {m.online ? (
                  <>
                    <Dot tone="ok" />
                    <span className="text-t2">Online</span>
                  </>
                ) : m.lastSeen ? (
                  <Tip label={exact(m.lastSeen)}>
                    <span tabIndex={0} className="truncate rounded tabular-nums text-t3 outline-offset-2">
                      Last seen {agoText(m.lastSeen, now)}
                    </span>
                  </Tip>
                ) : (
                  <span className="text-t3">Offline</span>
                )}
              </span>
              <span role="cell" className="max-sm:hidden">
                <CopyIp ip={m.ip} className="text-t3" />
              </span>
              <span role="cell" className="truncate text-right text-t3 max-sm:hidden">
                {m.exitNode ? "Exit node" : ""}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </motion.div>
  );
}
