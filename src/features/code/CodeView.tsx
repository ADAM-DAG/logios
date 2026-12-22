import {Connect} from "@/features/home/Overview";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { HBars } from "@/features/charts";
import { Limits } from "@/features/limits/Limits";
import { tokens } from "@/lib/format";
import { rise, stagger } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { Card, CardHeader } from "@/ui";
import { Activity } from "./Activity";
import { Summary } from "./Summary";
import { ThreadGroups } from "./ThreadGroups";
import { ThreadSheet } from "./ThreadSheet";

/** Code: what is running, what waits on me, what can I close, how fast am I burning tokens. */
export default function CodeView() {
  const reports=useStore(s=>s.overview?.reports);
  if(!reports)return <div className="mx-auto max-w-xl h-full px-5 pb-28 overflow-y-auto"><Connect/><Limits/></div>;
  return <ConnectedCode/>;
}
function ConnectedCode(){
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="@container h-full overflow-y-auto">
      <motion.div
        variants={stagger(0.02, 0.05)}
        initial="hidden"
        animate="show"
        className="mx-auto flex max-w-[1280px] flex-col gap-4 px-10 pb-24 pt-6 max-lg:px-6 max-sm:px-4 max-sm:pb-32 max-sm:pt-4"
      >
        <motion.div variants={rise}>
          <Summary />
        </motion.div>
        <motion.div variants={rise}>
          <Activity />
        </motion.div>
        <motion.div variants={rise} className="grid grid-cols-1 items-start gap-4 @min-[760px]:grid-cols-2">
          <Limits className="min-w-0" />
          <Projects />
        </motion.div>
        <motion.div variants={rise}>
          <ThreadGroups onOpen={setOpenId} />
        </motion.div>
      </motion.div>
      <ThreadSheet id={openId} onOpenChange={(open) => !open && setOpenId(null)} onSelect={setOpenId} />
    </div>
  );
}

function Projects() {
  const projects = useStore((s) => s.projects);
  const items = useMemo(
    () =>
      [...projects]
        .sort((a, b) => b.tokens - a.tokens)
        .map((p) => ({ key: p.project, label: p.project, value: p.tokens })),
    [projects],
  );
  return (
    <Card role="region" aria-label="Tokens by project" className="min-w-0">
      <CardHeader title="Tokens by project" className="mb-3" />
      {items.length === 0 ? (
        <p className="flex h-9 items-center text-sm text-t3">No usage yet.</p>
      ) : (
        <HBars items={items} format={tokens} />
      )}
    </Card>
  );
}
