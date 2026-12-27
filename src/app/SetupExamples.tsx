import { motion } from "motion/react";
import {
  ArrowDown,
  Laptop,
  Server,
  ArrowLeftRight,
  MessageCircle,
  Mail,
  SpellCheck,
  Mic,
} from "lucide-react";
import { Card, Mark } from "@/ui";
import { page } from "@/lib/motion";

const samples = {
  models: {
    title: "AI chat",
    icon: MessageCircle,
    text: "Your chosen model receives your message.",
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
  email: {
    title: "Email AI",
    icon: Mail,
    text: "Your email model receives text only when you request a summary or draft.",
    content: (
      <>
        <div className="rounded-xl bg-fill px-4 py-3">
          <p className="font-medium">Change of plans</p>
          <p className="text-t2 mt-1">
            Hi, our train is running late. Can we meet at the station at five
            instead of four?
          </p>
        </div>
        <div className="flex items-start gap-3">
          <Mark className="mt-1 shrink-0" />
          <p>Meet at the station at 5 instead of 4.</p>
        </div>
      </>
    ),
  },
  writing: {
    title: "Typo Bouncer",
    icon: SpellCheck,
    text: "Select text and press ⌃ ⌘ G to review corrections.",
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
    text: "Press ⌃ ⇧ Space to start and stop dictation.",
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

export function Example({
  id,
  speech,
  host,
}: {
  id: string;
  speech?: string;
  host: string;
}) {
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
        <p
          aria-live="polite"
          className="border-t border-line bg-raise px-5 py-4 text-t2 [overflow-wrap:anywhere]"
        >
          {id !== "speech"
            ? text
            : speech === "ssh"
              ? "Use dictation in the Docker dashboard on " +
                host +
                ". The Mac menu needs a separate connection."
              : speech === "existing"
                ? "Record on this Mac. Your connected speech service transcribes the audio."
                : speech === "mac"
                  ? "Use dictation in the local Docker dashboard."
                  : speech === "local"
                    ? "Whisper transcribes your audio on this Mac."
                    : text}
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
    <Card className="hidden md:flex flex-col justify-center gap-5 text-center">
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
            ? "Record on your Mac and let the server transcribe."
            : "Use local models for chat and dictation."}
        </p>
      </div>
    </Card>
  );
}
