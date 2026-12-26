import { motion } from "motion/react";
import {
  ArrowDown,
  Laptop,
  Server,
  ArrowLeftRight,
  MessageCircle,
  SpellCheck,
  Mic,
} from "lucide-react";
import { Card, Mark } from "@/ui";
import { page } from "@/lib/motion";

const samples = {
  models: {
    title: "AI chat",
    icon: MessageCircle,
    text: "Logios sends your question to the model you choose. Its reply appears here.",
    content: (
      <>
        <p className="self-end max-w-[90%] rounded-xl rounded-br-sm bg-fill-2 px-4 py-3">
          Make this friendlier. “Send the file today.”
        </p>
        <div className="flex items-start gap-3">
          <Mark className="mt-1 shrink-0" />
          <p>Could you send me the file today when you get a chance?</p>
        </div>
      </>
    ),
  },
  writing: {
    title: "Typo Bouncer",
    icon: SpellCheck,
    text: "Select a sentence and press ⌃ ⌘ G. Review the changes before replacing your text.",
    content: (
      <>
        <p className="text-t2">
          Are you <del className="text-t1">comming</del> to the meeting?
        </p>
        <ArrowDown className="text-t2" size={18} />
        <p>
          Are you{" "}
          <ins className="bg-white text-black rounded-sm no-underline px-1">
            coming
          </ins>{" "}
          to the meeting?
        </p>
      </>
    ),
  },
  speech: {
    title: "Dictation",
    icon: Mic,
    text: "Press ⌃ ⇧ Space to record, then press it again. Whisper or a speech service turns your voice into text.",
    content: (
      <>
        <div
          aria-hidden
          className="flex h-12 items-center justify-center gap-1"
        >
          {[
            3, 5, 11, 8, 18, 24, 16, 6, 12, 22, 32, 41, 29, 17, 14, 9, 16, 23,
            11, 6, 11, 17, 28, 37, 43, 29, 24, 13, 9, 14, 20, 7, 5, 3,
          ].map((h, i) => (
            <span
              key={i}
              style={{ height: h }}
              className="w-1 rounded-full bg-t1"
            />
          ))}
        </div>
        <p className="text-center">Let’s meet by the station at five.</p>
      </>
    ),
  },
};

export function Example({ id }: { id: string }) {
  const {
    title,
    icon: Icon,
    text,
    content,
  } = samples[id as keyof typeof samples] ?? samples.models;
  return (
    <Card flush className="flex flex-col overflow-hidden">
      <motion.div
        key={id}
        initial="enter"
        animate="center"
        variants={page}
        custom={1}
        className="flex flex-col flex-1"
      >
        <div className="flex items-center gap-2 px-5 pt-5 font-medium">
          <Icon size={17} />
          {title}
          <span className="ml-auto text-sm text-t2 font-normal">Example</span>
        </div>
        <div className="flex flex-1 flex-col justify-center gap-5 p-5 sm:px-7 text-lg">
          {content}
        </div>
        <p className="border-t border-line bg-raise px-5 py-4 text-t2">
          {text}
        </p>
      </motion.div>
    </Card>
  );
}

export function MachineMap({
  server,
  host,
}: {
  server: boolean;
  host: string;
}) {
  return (
    <Card className="flex flex-col justify-center gap-5 text-center">
      <div className="flex items-center justify-center gap-4 py-3" aria-hidden>
        <div className="relative">
          <Laptop size={90} strokeWidth={1} />
          <Mark
            className="absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2"
            size={24}
          />
        </div>
        {server && (
          <>
            <ArrowLeftRight size={26} className="text-t2" />
            <Server size={64} strokeWidth={1.3} />
          </>
        )}
      </div>
      <div className="grid gap-2 [overflow-wrap:anywhere]" aria-live="polite">
        <p className="font-medium text-lg">
          {server ? "This Mac + " + (host || "Linux server") : "This Mac"}
        </p>
        <p className="text-t2">
          {server
            ? "Logios runs on this Mac. Your server can keep models and services running while your Mac sleeps."
            : "Your dashboard runs here. You can connect services you already use without installing them again."}
        </p>
      </div>
    </Card>
  );
}
