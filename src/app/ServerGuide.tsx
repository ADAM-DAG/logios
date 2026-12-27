import { createContext, useContext, useState, type ReactNode } from "react";
import { ArrowRight, Check, ExternalLink, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { Button, Card, Mark } from "@/ui";
import { rise } from "@/lib/motion";

export const guideTitles = {
  usb: "Create an Ubuntu USB",
  install: "Install Ubuntu on the laptop",
  linux: "Prepare the Linux computer",
  code: "Pair this Mac",
};
type Guide = keyof typeof guideTitles;
export type ServerStage = "choose" | "ssh" | Guide;
export function isGuide(stage: ServerStage): stage is Guide {
  return stage !== "choose" && stage !== "ssh";
}

function Computer({ mac }: { mac: boolean }) {
  return (
    <div className="relative w-[88px] sm:w-[114px]">
      <svg
        viewBox="0 0 120 80"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
        aria-hidden
      >
        <rect x="12" y="5" width="96" height="60" rx="6" />
        <path
          d="M12 65 4 73q0 3 5 3h102q5 0 5-3l-8-8M48 69h24"
          strokeLinecap="round"
        />
        {!mac && (
          <path
            d="M42 25l11 10-11 10m18 0h17"
            strokeLinecap="round"
            strokeWidth="3.5"
          />
        )}
      </svg>
      {mac && (
        <Mark
          size={24}
          className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2"
        />
      )}
    </div>
  );
}

function Stick() {
  return (
    <svg
      viewBox="0 0 70 80"
      className="w-12 sm:w-[64px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M23 23V5h24v18M30 12v4m10-4v4" />
      <rect x="17" y="23" width="36" height="52" rx="6" />
      <path d="M29 64h12" strokeWidth="3" />
    </svg>
  );
}

export function Transfer({ stage }: { stage: Guide }) {
  const [from, to] = {
    usb: ["This Mac", "USB stick"],
    install: ["USB stick", "Spare laptop"],
    linux: ["This Mac", "Linux"],
    code: ["Linux", "This Mac"],
  }[stage];
  return (
    <Card className="flex items-center justify-center py-4 sm:py-7 px-2">
      <motion.div
        key={stage}
        variants={rise}
        initial="hidden"
        animate="show"
        className="grid items-center grid-cols-[1fr_auto_1fr] w-full max-w-[340px] gap-y-2 sm:gap-y-4 justify-items-center text-center font-medium text-sm"
      >
        {stage === "install" ? <Stick /> : <Computer mac={stage !== "code"} />}
        <ArrowRight
          className="text-t2"
          size={24}
          strokeWidth={1.6}
          aria-hidden
        />
        {stage === "usb" ? <Stick /> : <Computer mac={stage === "code"} />}
        <span>{from}</span>
        <span />
        <span>{to}</span>
      </motion.div>
    </Card>
  );
}

// Keep manual checkmarks when going back, scoped to this walkthrough.
const Checks = createContext<{
  checked: Set<string>;
  toggle: (title: string) => void;
} | null>(null);
export function GuideProgress({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState(() => new Set<string>());
  function toggle(title: string) {
    setChecked((previous) => {
      const next = new Set(previous);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }
  return (
    <Checks.Provider value={{ checked, toggle }}>{children}</Checks.Provider>
  );
}

export function Action({
  number,
  title,
  children,
  warning,
}: {
  number: number;
  title: string;
  children: ReactNode;
  warning?: string;
}) {
  const { checked, toggle } = useContext(Checks)!;
  const done = checked.has(title);
  return (
    <li className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0 after:absolute after:left-[13px] after:top-8 after:bottom-1 after:border-l after:border-line-2 last:after:hidden">
      <button
        type="button"
        aria-pressed={done}
        aria-label={title}
        className="col-span-2 grid grid-cols-subgrid gap-x-3 text-left items-center group"
        title={done ? "Mark as incomplete" : "Mark as complete"}
        onClick={() => toggle(title)}
      >
        <span
          className={
            "size-7 grid place-items-center rounded-full text-sm font-medium border transition-colors " +
            (done
              ? "bg-white text-black border-white"
              : "bg-card border-line-2 group-hover:border-t1")
          }
        >
          <Check
            size={16}
            strokeWidth={2.5}
            className={done ? "" : "hidden group-hover:block"}
          />
          {!done && <span className="group-hover:hidden">{number}</span>}
        </span>
        <span className="font-medium text-base sm:text-lg">{title}</span>
      </button>
      <div className="col-start-2 text-t2 grid gap-2 mt-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
        {children}
        {warning && (
          <p className="flex gap-2 text-warn items-start">
            <TriangleAlert size={16} className="shrink-0 mt-0.5" />
            {warning}
          </p>
        )}
      </div>
    </li>
  );
}

export function Resource({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      className="inline-flex items-center gap-1.5 w-fit text-t1 hover:underline underline-offset-4"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {children}
      <ExternalLink size={14} className="shrink-0" />
    </a>
  );
}

export function UbuntuGuide({
  stage,
  go,
}: {
  stage: "usb" | "install";
  go: (next: ServerStage) => void;
}) {
  return (
    <>
      {stage === "usb" ? (
        <ol>
          <Action number={1} title="Download Ubuntu Server LTS">
            <p>Choose the 64-bit PC image for most Intel or AMD laptops.</p>
            <Resource href="https://ubuntu.com/download/server">
              Get Ubuntu Server
            </Resource>
          </Action>
          <Action number={2} title="Select the downloaded file">
            <p>
              In balenaEtcher, click <strong>Flash from file</strong> and open
              the Ubuntu .iso.
            </p>
            <Resource href="https://etcher.balena.io/">
              Get balenaEtcher
            </Resource>
          </Action>
          <Action
            number={3}
            title="Choose the USB stick"
            warning="Flashing erases the selected USB stick. Copy any files you need elsewhere first."
          >
            <p>
              Plug it in, choose <strong>Select target</strong> and check the
              drive name and size.
            </p>
          </Action>
          <Action number={4} title="Write the installer">
            <p>
              Click <strong>Flash!</strong> and wait for verification before
              ejecting the USB stick.
            </p>
          </Action>
        </ol>
      ) : (
        <ol>
          <Action number={1} title="Start the laptop from USB">
            <p>
              Plug in power and insert the USB stick. Turn on the laptop and
              choose the USB stick in the boot menu.
            </p>
            <details>
              <summary className="cursor-pointer">
                How do I open the boot menu?
              </summary>
              <p>
                Press the key shown at startup, often F12 or Esc. Check the
                laptop’s guide if the drive doesn’t appear.
              </p>
            </details>
          </Action>
          <Action number={2} title="Connect to your network">
            <p>
              Select your language, keyboard and network. Use Ethernet if
              available.
            </p>
          </Action>
          <Action
            number={3}
            title="Review the laptop drive"
            warning="Using the entire disk erases all files on the selected drive. Back up the laptop before confirming."
          >
            <p>
              Check the disk name and size under Storage. Stop if you’re unsure.
            </p>
          </Action>
          <Action number={4} title="Create your account and enable SSH">
            <p>
              Choose a username and password. Select{" "}
              <strong>Install OpenSSH server</strong>. Remove the USB when
              prompted and restart.
            </p>
          </Action>
        </ol>
      )}
      <div className="flex flex-wrap justify-between items-center gap-3 pt-4 border-t border-line">
        {stage === "usb" ? (
          <Resource href="https://documentation.ubuntu.com/desktop/en/latest/how-to/create-a-bootable-usb-stick/#on-macos">
            USB guide
          </Resource>
        ) : (
          <Resource href="https://documentation.ubuntu.com/server/tutorial/basic-installation/">
            Ubuntu guide
          </Resource>
        )}
        <Button
          variant="solid"
          size="md"
          className="h-11 px-4 max-sm:w-full"
          onClick={() => go(stage === "usb" ? "install" : "linux")}
        >
          {stage === "usb" ? "My USB is ready" : "Linux is installed"}{" "}
          <ArrowRight size={16} />
        </Button>
      </div>
    </>
  );
}
