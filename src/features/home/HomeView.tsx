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
  const overview = useStore((s) => s.overview);
  const mail = overview?.services.some((s) => s.id === "mail");
  const reports = overview?.reports;
  const fallback = useStore((s) => !s.digest && s.digestState !== "loading");
  return (
    <div className="@container h-full overflow-y-auto">
      <motion.div
        variants={stagger(0.02, 0.045)}
        initial="hidden"
        animate="show"
        className="mx-auto max-w-[1280px] px-10 pb-24 pt-6 max-lg:px-6 max-sm:px-4 max-sm:pb-32 max-sm:pt-4"
      >
        <motion.div variants={rise}>
          <Day />
          {(reports || mail) && <Summary />}
        </motion.div>
        <div className="mt-4 grid grid-cols-1 items-start gap-4 @min-[760px]:grid-cols-[minmax(0,1fr)_320px] @min-[960px]:grid-cols-[minmax(0,1fr)_340px] @min-[1200px]:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Widgets />
            {mail && (
              <>
                <motion.div variants={rise}>
                  <Briefing />
                </motion.div>
                {fallback && (
                  <motion.div variants={rise}>
                    <Queue />
                  </motion.div>
                )}
              </>
            )}
            <ConnectionCard id="enkrio" />
            <ConnectionCard id="vikunja" />
            <ConnectionCard id="github" />
            <ConnectionCard id="gitea" />
            {Object.keys(overview?.panels ?? {})
              .filter((id) => id.startsWith("custom-"))
              .map((id) => (
                <ConnectionCard key={id} id={id} />
              ))}
            {reports && (
              <motion.div variants={rise}>
                <Threads />
              </motion.div>
            )}
            <motion.div variants={rise}>
              <Stack />
            </motion.div>
            <motion.div variants={rise}>
              <Capture />
            </motion.div>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <ConnectionCard id="kuma" />
            <ConnectionCard id="restic" />
            <ConnectionCard id="proxmox" />
            <ConnectionCard id="homeassistant" />
            <motion.div variants={rise}>
              <Machines />
            </motion.div>
            <motion.div variants={rise}>
              <Shortcuts />
            </motion.div>
            <motion.div variants={rise}>
              <Limits />
            </motion.div>
            {reports && (
              <motion.div variants={rise}>
                <Usage />
              </motion.div>
            )}
            {mail && (
              <motion.div variants={rise}>
                <MailToday />
              </motion.div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
