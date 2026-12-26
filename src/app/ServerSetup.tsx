import { useState, useEffect, useRef } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  ExternalLink,
  HardDrive,
  KeyRound,
  Laptop,
  LockKeyhole,
  Server,
  Terminal,
  Usb,
} from "lucide-react";
import { Card, Button } from "@/ui";
import { rise } from "@/lib/motion";
import { validHost } from "./agentPlan";

type Inventory = {
  arch: string;
  cores: number;
  memory: number;
  available: number | null;
  disk: number;
  dockerDisk: boolean;
  docker: string;
  compose: boolean;
  python: boolean;
  gpu: string;
  battery: boolean;
  lid: string;
};
type Response = {
  host?: string;
  inventory?: Inventory;
  error?: string;
  key?: string;
};
type Bridge = {
  postMessage: (request: {
    action: string;
    value: string;
  }) => Promise<Response>;
};
type Stage = "choose" | "usb" | "install" | "linux" | "code" | "ssh";

const tasks = {
  usb: "Help me prepare a spare computer for Ubuntu Server LTS. Check the hardware with me and locate the matching official Ubuntu image and signed checksums. With approval, download and verify them on my Mac. Leave USB writing, backups and disk selection to me.",
  install:
    "Guide me through booting the Ubuntu Server LTS installer, picking my network, creating a user and enabling OpenSSH. Pause for my disk and account choices. I will operate the laptop.",
  linux:
    "Help me prepare my Linux laptop for Logios. If you have local access on the laptop, check Python 3, OpenSSH and the private network. Offer to install missing prerequisites with approval. Otherwise guide me locally. I will transfer and run the Logios helper myself.",
  code: "Help me troubleshoot local pairing. Check that the computers share a trusted network, local network access is allowed and UDP 43726 can reach the Mac. I will verify the key ID, run the helper and enter the code myself.",
  ssh: "Help me find my Linux username and private address, verify the SSH host fingerprint on the laptop and test key-based access. Guide me locally if you cannot connect.",
};

function AgentTask({
  stage,
  host,
  report,
}: {
  stage: Exclude<Stage, "choose">;
  host: string;
  report?: Inventory;
}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const description = report
    ? "Check missing software and recommend where to run your tools."
    : {
        usb: "Have your agent find and verify the right Ubuntu download.",
        install:
          "Get step-by-step help with booting the USB and choosing installation options.",
        linux: "Ask your agent to check Python and SSH on the laptop.",
        code: "Ask your agent to troubleshoot the network. Keep the code private.",
        ssh: "Ask your agent to find the address and check SSH access.",
      }[stage];
  const task = report
    ? "Check Python 3.9+, Docker Engine 28+, Compose, available RAM, actual Docker disk space and sleep settings. Recommend which services fit. Explain any missing prerequisites, costs and permissions first. After my approval, fix only agreed prerequisites, then verify them. Docker group membership grants root-level access. Leave service installation until I choose my tools."
    : tasks[stage];
  const target =
    stage === "ssh" && validHost(host)
      ? "Target only " +
        host +
        ". Use the bundled Logios-Setup.zip from my running Logios.app. Extract privately and read AGENTS.md. Use --ssh " +
        host +
        " for remote installer commands. For a paired host use installer.remote.ssh_base with that same destination to respect the pinned key. Stop if unavailable or the key changed."
      : "";
  const text = [
    task,
    target,
    "Confirm which machine you can access. Ask before changes or downloads. Never erase disks, bypass verification, expose ports publicly or read pairing files, codes, passwords or private keys. Leave private prompts to me. Report what you verified.",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Card className="grid gap-3 justify-items-start md:col-start-1 md:row-start-2 self-start">
      <p className="text-t2">{description}</p>
      <Button
        size="md"
        className="h-10"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            setManual(true);
          }
        }}
      >
        {copied ? <Check size={17} /> : <Bot size={17} />}{" "}
        {copied ? "Task copied" : "Copy task for my agent"}
      </Button>
      {copied && (
        <p className="text-sm text-t2" role="status">
          Paste it into your agent to start.
        </p>
      )}
      {manual && <p role="status">Select the task below and press ⌘C.</p>}
      <details
        open={manual || undefined}
        className="text-sm text-t2 w-full min-w-0"
      >
        <summary className="cursor-pointer">View agent task</summary>
        <textarea
          className="w-full mt-2 p-2 rounded-md bg-fill text-t1"
          rows={6}
          readOnly
          aria-label="Agent task"
          value={text}
          onFocus={(e) => e.target.select()}
        />
      </details>
    </Card>
  );
}

function Findings({ data: d }: { data: Inventory }) {
  const small = !d.available || d.available < 12288 || d.disk < 20;
  const supported = ["x86_64", "aarch64"].includes(d.arch);
  const missing = [
    !d.python && "Python 3.9+",
    !(parseInt(d.docker) >= 28) && "Docker Engine 28+ access",
    !d.compose && "Docker Compose",
  ].filter(Boolean);
  return (
    <div className="grid gap-3 text-sm" role="status">
      <div className="flex items-center gap-2 font-medium">
        <Check size={17} /> Connected over SSH
      </div>
      <dl className="grid grid-cols-3 gap-3">
        {[
          ["CPU cores", d.cores],
          [
            "Available RAM",
            d.available == null
              ? "Unknown"
              : (d.available / 1024).toFixed(1) + " GB",
          ],
          [d.dockerDisk ? "Docker free" : "Home free", d.disk + " GB"],
        ].map(([label, value]) => (
          <div key={label} className="grid">
            <dt className="text-t2">{label}</dt>
            <dd className="text-lg font-medium">{value ?? "Unknown"}</dd>
          </div>
        ))}
      </dl>
      <p className="text-t2 [overflow-wrap:anywhere]">
        {d.arch} ·{" "}
        {d.memory ? (d.memory / 1024).toFixed(1) + " GB RAM" : "RAM unknown"} ·{" "}
        {d.gpu || "No GPU detected"}
      </p>
      <p>
        {!supported
          ? "Check Linux architecture support before installing."
          : small
            ? "Keep AI models on your Mac or use an existing provider. Try lightweight plugins here."
            : "The starter stack may fit. Check Docker storage and model requirements before installing."}
      </p>
      {missing.length > 0 ? (
        <p className="text-warn">
          Check {missing.join(" and ")} before installing.{" "}
          <a
            className="underline"
            href="https://docs.docker.com/engine/install/ubuntu/"
            target="_blank"
            rel="noreferrer"
          >
            Docker setup
          </a>
        </p>
      ) : (
        <p>Docker {d.docker} and Compose available.</p>
      )}
      {(d.battery || d.lid) && (
        <p className="text-t2">
          Keep the laptop plugged in.{" "}
          {d.lid === "ignore"
            ? "Check that it stays awake when closed."
            : "Leave the lid open until you verify sleep settings."}
        </p>
      )}
    </div>
  );
}

const paths = [
  [
    "usb",
    Laptop,
    "Set up a spare computer",
    "Install Ubuntu Server from a USB drive.",
  ],
  ["linux", Server, "I already have Linux", "Enable SSH and pair with a code."],
  [
    "ssh",
    KeyRound,
    "I already have SSH access",
    "Use a saved name or server address.",
  ],
] as const;
const guide = {
  usb: [
    Usb,
    "Create an Ubuntu USB",
    "On your Mac",
    "Download Ubuntu Server LTS for the spare computer. Use the 64-bit PC image for most Intel or AMD laptops.",
    "Back up both drives first. Writing the USB erases it.",
  ],
  install: [
    HardDrive,
    "Install Ubuntu Server",
    "On the spare computer",
    "Plug in power and Ethernet if possible. Boot from the USB, select the network and review the target disk. Create a username and select Install OpenSSH server. Remove the USB when prompted and restart.",
    "Using the entire disk erases its files. Confirm the disk yourself.",
  ],
  linux: [
    Terminal,
    "Prepare the laptop",
    "On the Linux computer",
    "Sign in as a regular user. Connect both computers to the same trusted home network. You'll need Python 3 and a writable USB drive or another private way to transfer one file.",
    "",
  ],
  code: [
    LockKeyhole,
    "Pair this Mac",
    "On the Linux computer",
    "Open a terminal in the folder with logios-pair.py. Run the command below without sudo. Approve SSH setup if needed, then match the Mac key ID before allowing access.",
    "",
  ],
  ssh: [
    Server,
    "Check the server",
    "On your Mac",
    "Use an SSH shortcut or a username and address. The check uses your existing SSH keys and reads system information.",
    "",
  ],
} as const;

export function ServerSetup({
  host,
  update,
  ready,
}: {
  host: string;
  update: (host: string) => void;
  ready: (ok: boolean) => void;
}) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    ready(!!host);
    return () => {
      mounted.current = false;
    };
  }, []);
  const [stage, setStage] = useState<Stage>(host ? "ssh" : "choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [id, setId] = useState("");
  const [report, setReport] = useState<Inventory>();
  const bridge = (
    window as Window & {
      webkit?: { messageHandlers?: { linuxSetup?: Bridge } };
    }
  ).webkit?.messageHandlers?.linuxSetup;
  function go(next: Stage) {
    setError("");
    setCode("");
    setReport(undefined);
    setStage(next);
    ready(next === "ssh");
    if (next !== "ssh") update("");
  }
  async function run(action: "export" | "pair" | "check", value = "") {
    if (!bridge) return;
    let found = false;
    setBusy(true);
    setError("");
    setReport(undefined);
    ready(false);
    try {
      const result = await bridge.postMessage({ action, value });
      if (!mounted.current) return;
      if (result.key) {
        setId(result.key);
        go("code");
      }
      if (result.host && validHost(result.host)) {
        found = true;
        update(result.host);
        setStage("ssh");
        setCode("");
        setReport(result.inventory);
      }
      setError(result.error ?? "");
    } catch {
      setError(
        "Couldn’t complete this step. Check network and file permissions or use existing SSH access.",
      );
    } finally {
      if (mounted.current) {
        setBusy(false);
        ready(action === "check" || !!found);
      }
    }
  }
  if (stage === "choose")
    return (
      <Card flush className="divide-y divide-line overflow-hidden">
        {paths.map(([to, Icon, label, detail]) => (
          <motion.button
            key={to}
            type="button"
            aria-label={label}
            whileTap={{ scale: 0.985 }}
            onClick={() => go(to)}
            className="w-full flex items-center text-left gap-3 p-4 hover:bg-card-hover"
          >
            <Icon size={20} className="shrink-0" />
            <span className="flex-1">
              <span className="block font-medium">{label}</span>
              <span className="block text-sm text-t2">{detail}</span>
            </span>
            <ChevronRight size={17} className="text-t2" />
          </motion.button>
        ))}
      </Card>
    );
  const [Icon, title, where, body, warning] = guide[stage];
  const valid = validHost(host);
  return (
    <>
      <motion.div
        key={stage}
        variants={rise}
        initial="hidden"
        animate="show"
        className="grid min-w-0 gap-4 md:col-start-2 md:row-span-2 md:row-start-1 content-start"
      >
        <div className="flex justify-between gap-2 items-center">
          <h2 className="flex gap-2 items-center font-medium text-lg">
            <Icon size={20} />
            {title}
          </h2>
          <Button variant="ghost" disabled={busy} onClick={() => go("choose")}>
            Change method
          </Button>
        </div>
        {stage !== "ssh" && (
          <p className="text-t2">
            <b className="text-t1 font-medium">{where}. </b>
            {body}
          </p>
        )}
        {warning && <p className="text-sm text-warn">{warning}</p>}
        {stage === "usb" && (
          <>
            <p>
              Open a USB imaging tool, select the downloaded ISO, then check the
              USB name and size before writing it. Copying the ISO as a file
              won’t make it bootable.
            </p>
            <a
              className="inline-flex items-center gap-2 underline"
              target="_blank"
              rel="noreferrer"
              href="https://ubuntu.com/download/server"
            >
              Download Ubuntu Server <ExternalLink size={15} />
            </a>
            <a
              className="inline-flex items-center gap-2 underline"
              target="_blank"
              rel="noreferrer"
              href="https://documentation.ubuntu.com/desktop/en/latest/how-to/create-a-bootable-usb-stick/"
            >
              How to write the USB <ExternalLink size={15} />
            </a>
            <Button size="md" className="h-10" onClick={() => go("install")}>
              My USB is ready <ArrowRight size={16} />
            </Button>
          </>
        )}
        {stage === "install" && (
          <>
            <details className="text-sm text-t2">
              <summary className="cursor-pointer">
                How do I boot from USB?
              </summary>
              <p className="mt-2">
                Insert the drive and turn on the laptop. Press the boot menu key
                shown at startup, often F12 or Esc. Choose the USB drive. If the
                installer cannot see your disk or network, stop and check the
                laptop’s guide.
              </p>
            </details>
            <a
              className="inline-flex items-center gap-2 underline"
              target="_blank"
              rel="noreferrer"
              href="https://documentation.ubuntu.com/server/tutorial/basic-installation/"
            >
              Ubuntu installation guide <ExternalLink size={15} />
            </a>
            <Button size="md" className="h-10" onClick={() => go("linux")}>
              Linux is installed <ArrowRight size={16} />
            </Button>
          </>
        )}
        {stage === "linux" && (
          <>
            <p>
              On your Mac, save the helper and transfer it to Linux. It expires
              in 30 minutes.
            </p>
            {bridge ? (
              <Button
                size="md"
                className="h-10"
                disabled={busy}
                onClick={() => run("export")}
              >
                Save pairing helper
              </Button>
            ) : (
              <p className="text-t2">
                Open the Logios Mac app to pair by code.
              </p>
            )}
            <details className="text-sm text-t2">
              <summary className="cursor-pointer">
                Set up SSH manually on Ubuntu
              </summary>
              <p className="mt-2">
                Run each line on the laptop. The last two show your username and
                addresses.
              </p>
              <pre className="my-2 whitespace-pre-wrap break-words text-t1">
                {
                  "sudo apt install openssh-server\nsudo systemctl enable --now ssh\nwhoami\nhostname -I"
                }
              </pre>
              <a
                className="underline"
                target="_blank"
                rel="noreferrer"
                href="https://documentation.ubuntu.com/server/how-to/security/openssh-server/"
              >
                Set up SSH keys
              </a>
            </details>
            <Button
              variant="ghost"
              size="md"
              disabled={busy}
              onClick={() => go("ssh")}
            >
              Enter an SSH address instead
            </Button>
          </>
        )}
        {stage === "code" && (
          <>
            <details className="text-sm text-t2">
              <summary className="cursor-pointer">
                Using a USB drive without a desktop?
              </summary>
              <p className="mt-2">
                Save the helper at the top of a writable USB drive. On Linux,
                run <code>lsblk -o NAME,SIZE,LABEL,MOUNTPOINTS</code> to
                identify its partition. If unsure, stop and ask your agent.
              </p>
              <p className="mt-2">
                If mounted, use <code>cd</code> followed by its mount point.
                Otherwise replace sdb1 below with the USB partition you
                identified.
              </p>
              <pre className="my-2 whitespace-pre-wrap break-words text-t1">
                {
                  "mkdir ~/logios-usb\nsudo mount -o ro,nosuid,nodev /dev/sdb1 ~/logios-usb\ncd ~/logios-usb"
                }
              </pre>
              <p>
                After pairing, run <code>cd ~</code> and{" "}
                <code>sudo umount ~/logios-usb</code> before removing it.
              </p>
            </details>
            <code className="bg-fill rounded-md p-3">
              python3 -I logios-pair.py
            </code>
            <p>
              Mac key ID <code className="select-all">{id}</code>
            </p>
            <p className="text-sm text-t2">
              Pairing gives this Mac ongoing SSH access. Keep the helper open
              and the code private.
            </p>
            <label className="grid gap-2">
              Code from the laptop
              <input
                autoComplete="off"
                inputMode="numeric"
                disabled={busy}
                value={code}
                onChange={(e) => {
                  setError("");
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                }}
                className="w-full text-center tabular-nums text-2xl tracking-[.35em] border border-line-2 bg-bg rounded-md py-2"
                placeholder="000000"
              />
            </label>
            <Button
              size="md"
              className="h-10"
              disabled={busy || code.length !== 6}
              onClick={() => run("pair", code)}
            >
              {busy ? "Connecting…" : "Pair and check"}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => go("linux")}>
              Save a new helper
            </Button>
          </>
        )}
        {stage === "ssh" && (
          <>
            <label className="grid gap-1.5">
              Server address
              <input
                value={host}
                disabled={busy}
                aria-label="SSH host"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={!!host && !valid}
                aria-describedby="host-hint"
                placeholder="sam@192.168.1.42"
                className="min-w-0 w-full border border-line-2 bg-card rounded-md px-3 py-2.5"
                onChange={(e) => {
                  setReport(undefined);
                  setError("");
                  update(e.target.value.trim());
                }}
              />
              <span
                id="host-hint"
                className={
                  "text-sm " + (host && !valid ? "text-warn" : "text-t2")
                }
              >
                {host && !valid
                  ? "Enter an SSH alias or user@host without a port, spaces or password."
                  : "SSH alias or user@host. No passwords."}
              </span>
            </label>
            {report && <Findings data={report} />}
            {bridge && (
              <Button
                size="md"
                className="h-10"
                disabled={!valid || busy}
                onClick={() => run("check", host)}
              >
                {busy
                  ? "Checking…"
                  : report
                    ? "Check again"
                    : "Check connection and hardware"}
              </Button>
            )}
          </>
        )}
        {error && (
          <p className="text-warn text-sm" role="alert">
            {error}
          </p>
        )}
      </motion.div>
      <AgentTask
        key={stage + host + !!report}
        stage={stage}
        host={host}
        report={report}
      />
    </>
  );
}
