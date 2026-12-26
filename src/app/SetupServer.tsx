import { useLayoutEffect, useRef, useState } from "react";
import { Sheet } from "@/ui";
import { guideTitles, isGuide, type ServerStage } from "./ServerGuide";
import { ServerSetup } from "./ServerSetup";
import { MachineMap } from "./SetupExamples";
import { validHost } from "./agentPlan";

// A half-entered address or a cancelled host change must never retarget installs.
export function SetupServer({
  saved,
  close,
  apply,
  existing,
}: {
  saved: string;
  close: () => void;
  apply: (host: string) => void;
  existing: () => void;
}) {
  const [host, update] = useState(saved);
  const [stage, setStage] = useState<ServerStage>(saved ? "ssh" : "choose");
  const section = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    section.current?.parentElement?.scrollTo(0, 0);
  }, [stage]);
  const title = isGuide(stage)
    ? guideTitles[stage]
    : stage === "choose"
      ? "Add a Linux server"
      : stage === "tailscale"
        ? "Connect over Tailscale"
        : "Connect your Linux server";
  return (
    <Sheet
      open
      title={title}
      width={850}
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <div
        ref={section}
        className="grid p-5 gap-5 grid-cols-1 md:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] md:grid-rows-[auto_1fr] md:gap-x-8"
      >
        {stage === "choose" && <MachineMap />}
        <ServerSetup
          stage={stage}
          setStage={setStage}
          host={host}
          update={update}
          continueLabel="Use this server"
          allowOffline
          planTools={() => {
            if (validHost(host)) apply(host);
          }}
          useExisting={existing}
        />
      </div>
    </Sheet>
  );
}
