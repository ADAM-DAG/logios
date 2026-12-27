import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { rise, stagger } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Machine, SourceState } from "@/lib/types";
import { Machines } from "@/app/Machines";
import { macApp, macSettings, revealSettings } from "@/lib/services";
import { Button, Page } from "@/ui";
import { tailnetOf, useNow } from "./fmt";
import { MachineCard } from "./MachineCard";
import { MachineSheet } from "./MachineSheet";
import { OtherDevices } from "./OtherDevices";
import { Dot } from "./parts";

function tailnetState(machines: Machine[], primary: Machine[], feed?: SourceState) {
  if (feed && !feed.ok) return { tone: "warn" as const, text: "Can't reach Tailscale", detail: feed.message };
  const off = primary.filter((m) => !m.online);
  if (off.length === primary.length && off.length > 0)
    return { tone: "bad" as const, text: off.length === 1 ? `${off[0].name} is offline` : "Both machines offline" };
  if (off.length) return { tone: "warn" as const, text: `${off[0].name} is offline` };
  const down = primary.flatMap((m) => (m.services ?? []).filter((s) => s.status === "down").map((s) => ({ s, m })));
  if (down.length === 1) return { tone: "warn" as const, text: `${down[0].s.name} is down on ${down[0].m.name}` };
  if (down.length > 1) return { tone: "warn" as const, text: `${down.length} services down` };
  if (machines.length === 0) return { tone: "off" as const, text: "No devices" };
  return { tone: "ok" as const, text: "All good" };
}

export default function MachinesView() {
  const machines = useStore((s) => s.machines);
  const live = useStore((s) => s.live);
  const feed = useStore((s) => s.sources.tailscale);
  const macFeed = useStore((s) => s.sources.mac);
  const now = useNow(10e3);
  const [openId, setOpenId] = useState<string | null>(null);

  const { primary, others } = useMemo(() => {
    const primary = machines.filter((m) => m.primary).sort((a, b) => Number(!!b.self) - Number(!!a.self));
    return { primary, others: machines.filter((m) => !m.primary) };
  }, [machines]);

  const feedDown = live && feed?.ok === false ? feed : undefined;
  const stale = primary.some(m => m.online && (m.self || m.id === "connected-mac") && m.stats && now - m.stats.reportedAt > 45000);
  const state = stale ? {tone:"warn" as const,text:"Readings out of date", detail:"Refresh the dashboard to reconnect"} : tailnetState(machines, primary, feedDown);
  const online = machines.filter((m) => m.online).length;
  const tailnet = tailnetOf(machines);
  const single = primary.length === 1;

  return (
    <Page>
      <motion.div variants={stagger(0.02, 0.05)} initial="hidden" animate="show">
        <motion.div
          variants={rise}
          data-tailnet-state={state.tone}
          className="mb-5 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        >
          <span className="flex items-center gap-2">
            <Dot tone={state.tone} />
            <span className="font-medium text-t1">{state.text}</span>
          </span>
          {state.detail && <span className="min-w-0 truncate text-t3">{state.detail}</span>}
          <span aria-hidden className="h-3 w-px bg-line-2" />
          <span className="tabular-nums text-t2">
            {online} of {machines.length} devices online
          </span>
          {macSettings ? <Button className="ml-auto" onClick={() => revealSettings("machines")}>Machines &amp; Stats</Button> : macApp && <div className="ml-auto"><Machines welcome /></div>}
          {tailnet && <span className="ml-auto text-t3 max-sm:hidden">{tailnet}</span>}
        </motion.div>

        {navigator.userAgent.includes("LogiosServer/1") && !machines.some(m=>m.id==="connected-mac") && (
          <motion.div variants={rise} className="mb-4 border border-line rounded-xl p-4 text-sm bg-card">
            <h2 className="font-medium">Mac stats aren’t shared</h2>
            <p className="mt-1 text-t2">{macSettings
              ? "Open Machines & Stats to share this Mac’s readings with this server."
              : "Choose Share Mac stats in the window bar to see this Mac alongside the server."}</p>
          </motion.div>
        )}
        {primary.length > 0 && (
          <div className="@container">
            <div className="grid grid-cols-1 gap-x-4 @min-[720px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {primary.map((m, i) => (
                <MachineCard
                  key={m.id}
                  m={m}
                  now={now}
                  source={live && !m.self ? macFeed : undefined}
                  onOpen={() => setOpenId(m.id)}
                  className={cn(single && "col-span-full", i > 0 && "@max-[719px]:mt-4")}
                />
              ))}
            </div>
          </div>
        )}

        {others.length > 0 && (
          <div className="mt-10">
            <OtherDevices machines={others} now={now} />
          </div>
        )}
      </motion.div>

      <MachineSheet
        machine={openId ? machines.find((m) => m.id === openId) : undefined}
        now={now}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </Page>
  );
}
