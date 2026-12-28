import { useState } from "react";
import { HomeColumn } from "./HomeColumn";
import { ConnectionCard } from "./ConnectionCard";
import { Capture } from "./Capture";
import { Day, Stack, Shortcuts } from "./Overview";
import { Widgets } from "./Widgets";
import { motion } from "motion/react";
import { Limits } from "@/features/limits/Limits";
import { rise, stagger } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { Briefing } from "./Briefing";
import { Machines } from "./Machines";
import { MailToday } from "./MailToday";
import { Queue } from "./Queue";
import { Summary } from "./Summary";
import { Threads } from "./Threads";
import { Usage } from "./Usage";

/**
 * Home: a slim status line, then a few grey cards. On the left, Hermes's
 * briefing (the few things in the inbox that matter) and the coding threads.
 * On the right, the glance: limits, machines, tokens, inbox.
 */
export default function HomeView() {
  const [mode, edit] = useState<"arrange" | "create">();
  const overview = useStore((s) => s.overview);
  const mail = overview?.services.some((s) => s.id === "mail");
  const reports = overview?.reports;
  const fallback = useStore((s) => !s.digest && s.digestState !== "loading");
  const panels = overview?.panels ?? {};
  const links = (ids: string[]) =>
    ids.map((id) => panels[id] && <ConnectionCard key={id} id={id} />);
  const mainLinks = links([
    "enkrio",
    "vikunja",
    "github",
    "gitea",
    ...Object.keys(panels).filter((id) => id.startsWith("custom-")),
  ]);
  const sideLinks = links(["kuma", "restic", "proxmox", "homeassistant"]);
  return (
    <div className="@container h-full overflow-y-auto">
      <motion.div
        variants={stagger(0.02, 0.045)}
        initial="hidden"
        animate="show"
        className="mx-auto max-w-[1280px] px-10 pb-24 pt-6 max-lg:px-6 max-sm:px-4 max-sm:pb-32 max-sm:pt-4"
      >
        <motion.div variants={rise}>
          <Day
            editing={!!mode}
            toggle={() => edit(mode ? undefined : "arrange")}
          />
          {(reports || mail) && <Summary />}
        </motion.div>
        <div className="mt-4 grid grid-cols-1 items-start gap-4 @min-[760px]:grid-cols-[minmax(0,1fr)_320px] @min-[960px]:grid-cols-[minmax(0,1fr)_340px] @min-[1200px]:grid-cols-[minmax(0,1fr)_380px]">
          <HomeColumn
            column="Main"
            editing={mode === "arrange"}
            cards={{
              Briefing: mail && <Briefing />,
              Queue: mail && fallback && <Queue />,
              Connections: mainLinks.some(Boolean) && (
                <div className="grid gap-4">{mainLinks}</div>
              ),
              Threads: reports && <Threads />,
              Services: <Stack />,
              "Quick note": <Capture />,
            }}
          >
            <Widgets
              edit={mode === "arrange"}
              creating={mode === "create"}
              create={() => edit("create")}
              close={() => edit(undefined)}
            />
          </HomeColumn>
          <HomeColumn
            column="Side"
            editing={mode === "arrange"}
            cards={{
              Monitoring: sideLinks.some(Boolean) && (
                <div className="grid gap-4">{sideLinks}</div>
              ),
              Machines: <Machines />,
              Shortcuts: <Shortcuts createWidget={() => edit("create")} />,
              Limits: <Limits />,
              Usage: reports && <Usage />,
              Inbox: mail && <MailToday />,
            }}
          />
        </div>
      </motion.div>
    </div>
  );
}
