import { useState } from "react";
import { Tooltip } from "radix-ui";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CircleAlert,
  Laptop,
  Terminal,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { rise } from "@/lib/motion";
import { Command, SetupArt } from "./SetupArt";
import { Resource } from "./ServerGuide";
import { validHost } from "./agentPlan";

const tailnet = (
  <Resource href="https://tailscale.com/docs/how-to/quickstart">
    Set up Tailscale
  </Resource>
);
const tailSSH = (
  <Resource href="https://tailscale.com/docs/features/tailscale-ssh">
    How Tailscale SSH works
  </Resource>
);
const keys = (
  <Resource href="https://documentation.ubuntu.com/server/how-to/security/openssh-server/">
    Ubuntu’s SSH key guide
  </Resource>
);

type Step = {
  title: string;
  text: string;
  command?: string;
  mac?: boolean;
  link?: React.ReactNode;
  shortcut?: string;
};
const guides = {
  installer: [
    {
      mac: true,
      title: "Open the app folder",
      text: "In Finder, right-click Logios.app and choose Show Package Contents.",
    },
    {
      mac: true,
      title: "Find the installer",
      text: "Open Contents, then Resources. Copy Logios-Setup.zip into a new private folder outside the app.",
    },
    {
      mac: true,
      title: "Extract the copy",
      text: "Double-click the copied ZIP. Open the extracted folder and look for logios.py. Return to setup for the Terminal step.",
    },
  ],
  tailscale: [
    {
      mac: true,
      title: "Connect both computers",
      text: "Open Tailscale on your Mac. Make sure your Linux computer is listed and online in the same network.",
      link: tailnet,
    },
    {
      title: "Get your login address",
      text: "Open Terminal on Linux and run this. It prints your username and Tailscale IP together.",
      command: 'echo "$(whoami)@$(tailscale ip -4)"',
    },
    {
      mac: true,
      title: "Enter the result in Logios",
      text: "It should look like sam@100.101.102.103. You can also use sam@workshop with MagicDNS. You need an SSH key or permission to use Tailscale SSH.",
      link: tailSSH,
    },
  ],
  address: [
    {
      title: "Find your username",
      text: "Run this in the Linux terminal. Keep the name it prints.",
      command: "whoami",
    },
    {
      title: "Find the private address",
      text: "Use the address for the same network as your Mac. A home Wi-Fi address often starts with 192.168.",
      command: "hostname -I",
    },
    {
      mac: true,
      title: "Put them together",
      text: "Enter your username, an @ sign and the address. For example, sam@192.168.1.42. If you have a saved SSH name, use that instead.",
    },
  ],
  ubuntu: [
    {
      title: "Check whether SSH is running",
      text: "On Ubuntu, run this first. If it says active, skip the install and start steps.",
      command: "systemctl is-active ssh",
      shortcut: "SSH is already active",
    },
    {
      title: "Install OpenSSH if missing",
      text: "Only do this on a computer you manage. This adds a service for remote logins.",
      command: "sudo apt install openssh-server",
    },
    {
      title: "Start SSH",
      text: "This enables SSH now and after a restart. Keep access private to your network.",
      command: "sudo systemctl enable --now ssh",
    },
    {
      mac: true,
      title: "Choose how to sign in",
      text: "Use the pairing helper on your home network or set up an SSH key. Logios can’t type a password for you.",
      link: keys,
    },
  ],
  usb: [
    {
      title: "Identify your USB drive",
      text: "Check the label and size. If there’s a mount point, open that folder and skip the next step. Stop if you’re unsure which partition is yours.",
      command: "lsblk -o NAME,SIZE,LABEL,MOUNTPOINTS",
      shortcut: "I opened the USB folder",
    },
    {
      title: "Mount the partition read-only",
      text: "Create an empty folder called logios-usb in your home folder. Replace PARTITION with the name you verified, such as sdb1.",
      command: "sudo mount -o ro,nosuid,nodev /dev/PARTITION ~/logios-usb",
    },
    {
      title: "Open the helper folder",
      text: "For a drive you just mounted, run this, then return to the pairing screen. After pairing, leave the folder and unmount the drive before unplugging it.",
      command: "cd ~/logios-usb",
    },
  ],
} satisfies Record<string, Step[]>;

export function ConnectionGuide({
  topic,
  label,
}: {
  topic: keyof typeof guides;
  label: string;
}) {
  const [open, show] = useState(false);
  const [index, go] = useState(0);
  const steps: Step[] = guides[topic];
  const step = steps[index];
  const last = index === steps.length - 1;
  const Icon = step.mac ? Laptop : Terminal;
  return (
    <Tooltip.Provider>
      <button
        type="button"
        className="flex items-center justify-between gap-2 text-left text-t2 hover:text-t1 py-2"
        onClick={() => {
          go(0);
          show(true);
        }}
      >
        {label}
        <ChevronRight size={16} className="shrink-0" />
      </button>
      <Sheet
        title={label}
        open={open}
        onOpenChange={show}
        footer={
          <div className="flex gap-2 justify-between">
            <Button
              size="md"
              className="h-10"
              variant="ghost"
              onClick={() => (index ? go(index - 1) : show(false))}
            >
              <ArrowLeft size={16} />
              {index ? "Previous" : "Back"}
            </Button>
            <Button
              size="md"
              className="h-10"
              variant="solid"
              onClick={() => (last ? show(false) : go(index + 1))}
            >
              {last ? "Return to setup" : "Next"}
              <ArrowRight size={16} />
            </Button>
          </div>
        }
      >
        <div className="p-5 grid grid-cols-1 gap-5">
          <div className="flex gap-1">
            {steps.map((s, i) => (
              <span
                key={s.title}
                className={
                  "h-1 rounded-full flex-1 " +
                  (i <= index ? "bg-t1" : "bg-fill")
                }
              />
            ))}
          </div>
          <motion.div
            key={index}
            variants={rise}
            initial="hidden"
            animate="show"
            aria-live="polite"
            className="grid gap-4 min-w-0"
          >
            <div className="flex gap-2 items-center text-t2">
              <Icon size={18} />
              {step.mac ? "On your Mac" : "On Linux"}
              <span className="ml-auto">
                Step {index + 1} of {steps.length}
              </span>
            </div>
            <Card className="py-2">
              <SetupArt
                scene={
                  topic === "installer"
                    ? "folder"
                    : topic === "tailscale"
                      ? "tailscale"
                      : "ssh"
                }
                device={step.mac ? "mac" : "linux"}
              />
            </Card>
            <h3 className="text-2xl font-medium tracking-tight">
              {step.title}
            </h3>
            <p className="text-t2 leading-relaxed">{step.text}</p>
            {step.command && <Command value={step.command} />}
            {step.link}
            {step.shortcut && (
              <Button
                size="md"
                className="h-10 justify-self-start"
                onClick={() =>
                  topic === "usb" ? show(false) : go(steps.length - 1)
                }
              >
                {step.shortcut}
                <ArrowRight size={15} />
              </Button>
            )}
          </motion.div>
        </div>
      </Sheet>
    </Tooltip.Provider>
  );
}

const issues = {
  changed: [
    "The server identity changed",
    "Stop here. Confirm the computer and its new fingerprint directly with its owner. Keep the saved key until you know why it changed.",
  ],
  trust: [
    "Verify this computer first",
    "Compare the server’s fingerprint on both computers before accepting the first connection.",
  ],
  auth: [
    "SSH rejected the login",
    "Check the Linux username. If Terminal asks for a password every time, use an SSH key or pair on your home network.",
  ],
  dns: [
    "Your Mac can’t find that name",
    "Check the spelling or use the server’s private IP address.",
  ],
  refused: [
    "The computer refused SSH",
    "Check that SSH is running on Linux. For a custom port, use the saved SSH name from your Mac.",
  ],
  unreachable: [
    "The server didn’t answer",
    "Wake the Linux computer and make sure both devices are online on the same private network.",
  ],
  approval: [
    "Tailscale needs your approval",
    "Finish the private sign-in in Terminal, then try again here.",
  ],
  python: [
    "SSH worked. Python didn’t start.",
    "On Linux, check Python below. Install Python 3.9 or later if missing and make sure SSH can find python3.",
  ],
  platform: [
    "This computer isn’t running Linux",
    "Check the address. For tools running on your Mac, change the setup method and choose This Mac.",
  ],
  config: [
    "Check your SSH settings",
    "Open Mac Terminal and try your usual SSH login. Resolve any configuration or key file warnings there before retrying.",
  ],
  report: [
    "Couldn’t read the hardware report",
    "Check that your login can run Python 3.9 or later without opening an interactive shell.",
  ],
  timeout: [
    "The check took too long",
    "Make sure the server is awake. If SSH needs a private sign-in, finish it in Mac Terminal first.",
  ],
  pairing: [
    "Couldn’t load the saved pairing",
    "Check the address and confirm the paired computer. To pair again, choose Change method, then I already have Linux.",
  ],
  local: [
    "Your Mac couldn’t start the check",
    "Close any other Logios setup windows and try again.",
  ],
  ssh: [
    "SSH ended before the check finished",
    "Try signing in privately in Mac Terminal. If it asks for a password every time, set up an SSH key or pair on your home network.",
  ],
} as const;
export type Issue = keyof typeof issues;

export function ConnectionIssue({
  issue,
  host,
  tail,
  paired,
}: {
  issue: Issue;
  host: string;
  tail: boolean;
  paired: boolean;
}) {
  const [title, text] = issues[issue] ?? issues.ssh;
  const verify = issue === "trust";
  const [compare, setCompare] = useState(false);
  const signIn = [
    "trust",
    "auth",
    "approval",
    "ssh",
    "timeout",
    "report",
  ].includes(issue);
  const login = validHost(host) && !paired && signIn;
  return (
    <Card className="grid gap-3 [overflow-wrap:anywhere]">
      <div role="alert" className="grid gap-2">
        <h3 className="flex items-center gap-2 font-medium text-lg">
          <CircleAlert className="text-warn shrink-0" size={18} />
          {title}
        </h3>
        <p className="text-t2">
          {paired && signIn
            ? "This address uses the pairing helper’s key. Check that the Linux helper finished and accepted the matching Mac key ID. Retry with the exact paired address."
            : text}
        </p>
      </div>
      {tail && (issue === "dns" || issue === "unreachable") && (
        <ConnectionGuide topic="tailscale" label="Find the Tailscale IP" />
      )}
      {issue === "refused" && (
        <ConnectionGuide topic="ubuntu" label="Check SSH on Ubuntu" />
      )}
      {issue === "python" && <Command value="python3 --version" />}
      {login && verify && !compare && (
        <>
          <p className="font-medium">
            1. On Linux, get the OpenSSH fingerprint
          </p>
          <Command value="ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub" />
          {tail && (
            <div className="text-sm text-t2">
              Tailscale SSH uses its own identity. Verify it separately.{" "}
              {tailSSH}
            </div>
          )}
          <Button
            size="md"
            className="h-10 justify-self-start"
            onClick={() => setCompare(true)}
          >
            Compare on Mac <ArrowRight size={15} />
          </Button>
        </>
      )}
      {login && (!verify || compare) && (
        <div className="grid gap-2">
          <p className="font-medium">
            {verify ? "2. Compare in Mac Terminal" : "Run in Mac Terminal"}
          </p>
          <Command
            value={
              "ssh -o StrictHostKeyChecking=ask -o ForwardAgent=no -o ClearAllForwardings=yes " +
              host +
              " python3 --version"
            }
          />
          <p className="text-sm text-t2">
            {verify
              ? "Only type yes if the key type and fingerprint match. Stop on any mismatch."
              : "When you see a Python version, choose Try again."}
          </p>
          {verify && (
            <Button
              variant="ghost"
              size="md"
              className="justify-self-start"
              onClick={() => setCompare(false)}
            >
              <ArrowLeft size={15} />
              Linux fingerprint
            </Button>
          )}
        </div>
      )}
      {issue === "auth" && !paired && (tail ? tailSSH : keys)}
    </Card>
  );
}
