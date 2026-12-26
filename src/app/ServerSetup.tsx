import { useState, useEffect, useRef } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronRight,
  ExternalLink,
  KeyRound,
  Network,
  Cpu,
  MemoryStick,
  HardDrive,
  CircleCheck,
  CircleAlert,
  PlugZap,
  Laptop,
  Server,
} from "lucide-react";
import { Card, Button } from "@/ui";
import { rise } from "@/lib/motion";
import {
  Action,
  Transfer,
  GuideProgress,
  UbuntuGuide,
  type ServerStage as Stage,
} from "./ServerGuide";
import { SetupArt, Command } from "./SetupArt";
import { validHost } from "./agentPlan";

type Inventory = {
  arch: string;
  cores: number | null;
  memory: number | null;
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

const tasks = {
  usb: "Help me prepare a spare computer for Ubuntu Server LTS. Check the hardware with me and locate the matching official Ubuntu image and signed checksums. With approval, download and verify them on my Mac. Leave USB writing, backups and disk selection to me.",
  install:
    "Guide me through booting the Ubuntu Server LTS installer, picking my network, creating a user and enabling OpenSSH. Pause for my disk and account choices. I will operate the laptop.",
  linux:
    "Help me prepare my Linux laptop for Logios. If you have local access on the laptop, check Python 3, OpenSSH and the private network. Offer to install missing prerequisites with approval. Otherwise guide me locally. I will transfer and run the Logios helper myself.",
  code: "Help me troubleshoot local pairing. Check that the computers share a trusted network, local network access is allowed and UDP 43726 can reach the Mac. I will verify the key ID, run the helper and enter the code myself.",
  tailscale:
    "Help me connect to my Linux computer over my existing tailnet. Verify MagicDNS or the Tailscale IPv4 address, SSH access and the host key. Never change access rules, expose ports or ask for sign-in links.",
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
        tailscale: "Check Tailscale and SSH access on both machines.",
        ssh: "Ask your agent to find the address and check SSH access.",
      }[stage];
  const task = report
    ? "Check Python 3.9+, Docker Engine 28+, Compose, available RAM, actual Docker disk space and sleep settings. Recommend which services fit. Explain any missing prerequisites, costs and permissions first. After my approval, fix only agreed prerequisites, then verify them. Docker group membership grants root-level access. Leave service installation until I choose my tools."
    : tasks[stage];
  const target =
    (stage === "ssh" || stage === "tailscale") && validHost(host)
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
    <details className="md:col-start-1 md:row-start-2 self-start text-t2">
      <summary className="cursor-pointer">Get help from my AI agent</summary>
      <Card className="mt-2 grid gap-3 justify-items-start">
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
    </details>
  );
}

function Findings({ data: d }: { data: Inventory }) {
  const small = !d.available || d.available < 12288 || !d.disk || d.disk < 20;
  const supported = ["x86_64", "aarch64"].includes(d.arch);
  const docker = parseInt(d.docker) >= 28 && d.compose;
  const stats = [
    { Icon: Cpu, label: "CPU cores", value: d.cores ?? "Unknown" },
    {
      Icon: MemoryStick,
      label: "Available RAM",
      value:
        d.available == null
          ? "Unknown"
          : (d.available / 1024).toFixed(1) + " GB",
    },
    {
      Icon: HardDrive,
      label: d.dockerDisk ? "Docker free" : "Home free",
      value: d.disk + " GB",
    },
  ];
  return (
    <div className="grid gap-4" role="status">
      <Card flush className="divide-y divide-line">
        <dl className="grid grid-cols-3 divide-x divide-line py-4">
          {stats.map(({ Icon, label, value }) => (
            <div key={label} className="px-2 sm:px-4">
              <dt className="flex gap-2 items-center text-t2 text-xs sm:text-sm">
                <Icon className="max-sm:hidden" size={15} />
                {label}
              </dt>
              <dd className="mt-1 text-base sm:text-xl font-medium tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-3 p-4">
          {[
            [d.python, "Python 3.9+"],
            [docker, "Docker 28+ and Compose"],
          ].map(([ok, label]) => (
            <div className="flex gap-2 items-center" key={String(label)}>
              {ok ? (
                <CircleCheck size={16} className="text-ok" />
              ) : (
                <CircleAlert size={16} className="text-warn" />
              )}
              <span className="flex-1">{label}</span>
              {ok ? (
                <span className="text-sm text-t2">Ready</span>
              ) : (
                <a
                  className="text-sm underline underline-offset-4"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    label === "Python 3.9+"
                      ? "https://www.python.org/downloads/"
                      : "https://docs.docker.com/engine/install/"
                  }
                >
                  Setup guide ↗
                </a>
              )}
            </div>
          ))}
        </div>
      </Card>
      <div className="grid gap-1">
        <h3 className="font-medium text-lg">
          {!supported
            ? "Check Linux compatibility"
            : small
              ? "Best for lightweight tools"
              : "Room for local models"}
        </h3>
        <p className="text-t2">
          {!supported
            ? "Confirm support for this CPU before installing."
            : small
              ? "Keep AI models on your Mac or use an existing provider."
              : "Check the model size and Docker storage before downloading."}
        </p>
        {(d.battery || d.lid) && (
          <p className="flex gap-2 text-sm text-t2 items-center">
            <PlugZap size={15} className="shrink-0" />
            Keep the laptop plugged in and check lid sleep settings.
          </p>
        )}
      </div>
      <details className="text-sm text-t2">
        <summary className="cursor-pointer">Hardware details</summary>
        <p className="pt-2 [overflow-wrap:anywhere]">
          {d.arch} ·{" "}
          {d.memory ? (d.memory / 1024).toFixed(1) + " GB RAM" : "RAM unknown"}{" "}
          · {d.gpu || "No GPU detected"}
        </p>
        <p>
          {d.docker ? "Docker " + d.docker : "Docker unavailable"}.{" "}
          {!d.dockerDisk &&
            "Free space refers to the home drive. Check the Docker disk separately."}
        </p>
      </details>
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
  [
    "tailscale",
    Network,
    "Use Tailscale",
    "Connect by private IP or MagicDNS name.",
  ],
  ["linux", Server, "I already have Linux", "Enable SSH and pair with a code."],
  [
    "ssh",
    KeyRound,
    "I already have SSH access",
    "Use a saved name or server address.",
  ],
] as const;
export function ServerSetup({
  stage,
  setStage,
  host,
  update,
  ready,
}: {
  host: string;
  stage: Stage;
  setStage: (next: Stage) => void;
  update: (host: string) => void;
  ready: (ok: boolean) => void;
}) {
  const tail = stage === "tailscale";
  const ssh = stage === "ssh" || tail;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    ready(!!host);
    return () => {
      mounted.current = false;
    };
  }, []);
  const [fromUsb, setFromUsb] = useState(false);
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
    if (stage === "choose") setFromUsb(next === "usb");
    setError("");
    setCode("");
    setReport(undefined);
    setStage(next);
    ready(next === "ssh" || next === "tailscale");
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
        if (!tail) setStage("ssh");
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
  const previous =
    stage === "install"
      ? "usb"
      : stage === "linux" && fromUsb
        ? "install"
        : stage === "code"
          ? "linux"
          : "choose";
  const valid = validHost(host);
  return (
    <>
      {ssh && (
        <div className="grid gap-3 self-start">
          <Card className="grid gap-3 py-6">
            <SetupArt scene={tail ? "tailscale" : "ssh"} connected={!!report} />
            <div className="flex gap-2 justify-center items-center font-medium">
              <span
                className={
                  "size-2 rounded-full " + (report ? "bg-ok" : "bg-t3")
                }
              />
              {report
                ? "Connected over SSH"
                : tail
                  ? "This Mac to your tailnet"
                  : "This Mac to Linux"}
            </div>
          </Card>
          <div className="flex justify-between">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => go("choose")}
            >
              <ArrowLeft size={14} /> Change method
            </Button>
            {bridge && report && (
              <Button disabled={busy} onClick={() => run("check", host)}>
                Check again
              </Button>
            )}
          </div>
        </div>
      )}
      {!ssh && (
        <div className="grid gap-3 self-start">
          <Transfer stage={stage} />
          <div className="flex items-center justify-between">
            {previous !== "choose" && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => go(previous)}
              >
                <ArrowLeft size={14} /> Back
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => go("choose")}
            >
              Change method
            </Button>
          </div>
        </div>
      )}
      <GuideProgress>
        <motion.div
          key={stage}
          variants={rise}
          initial="hidden"
          animate="show"
          className="grid min-w-0 gap-4 md:col-start-2 md:row-span-2 md:row-start-1 content-start"
        >
          {tail && !report && (
            <ol>
              <Action number={1} title="Connect both devices">
                Sign in to the same tailnet on your Mac and Linux computer.
                <a
                  className="text-t1 underline underline-offset-4"
                  target="_blank"
                  rel="noreferrer"
                  href="https://tailscale.com/docs/how-to/quickstart"
                >
                  Set up Tailscale ↗
                </a>
              </Action>
              <Action number={2} title="Find the Linux address">
                Run on Linux. Enter the result on this Mac.
                <Command value={'echo "$(whoami)@$(tailscale ip -4)"'} />
              </Action>
            </ol>
          )}
          {(stage === "usb" || stage === "install") && (
            <UbuntuGuide stage={stage} go={go} />
          )}
          {stage === "linux" && (
            <>
              <ol>
                <Action number={1} title="Connect both computers">
                  <p>
                    Use the same trusted home network. Wi-Fi and Ethernet both
                    work.
                  </p>
                </Action>
                <Action number={2} title="Sign in on Linux">
                  <p>
                    Use your regular account. In Terminal, run{" "}
                    <code>python3 --version</code> to check for Python 3.9 or
                    later.
                  </p>
                </Action>
                <Action number={3} title="Save the helper on this Mac">
                  <p>
                    Choose a writable USB stick or transfer the file privately.
                    The helper expires after 30 minutes.
                  </p>
                </Action>
              </ol>
              {bridge ? (
                <Button
                  size="md"
                  variant="solid"
                  className="h-11"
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
                  Run each line on the laptop. The last two show your username
                  and addresses.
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
                onClick={() => go("tailscale")}
              >
                <Network size={16} /> Use Tailscale
              </Button>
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
              <ol>
                <Action number={1} title="Run the helper on Linux">
                  <p>
                    Transfer logios-pair.py to Linux. Open Terminal in its
                    folder and run this command without sudo.
                  </p>
                  <code className="bg-card rounded-md px-3 py-2 text-t1 select-all">
                    python3 -I logios-pair.py
                  </code>
                  <details className="text-sm text-t2">
                    <summary className="cursor-pointer">
                      Using a USB drive without a desktop?
                    </summary>
                    <p className="mt-2">
                      Save the helper at the top of a writable USB drive. On
                      Linux, run{" "}
                      <code>lsblk -o NAME,SIZE,LABEL,MOUNTPOINTS</code> to
                      identify its partition. If unsure, stop and verify the
                      drive name and size.
                    </p>
                    <p className="mt-2">
                      If mounted, use <code>cd</code> followed by its mount
                      point. Otherwise replace sdb1 below with the USB partition
                      you identified.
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
                </Action>
                <Action number={2} title="Match the Mac key ID">
                  <p>
                    Approve SSH setup if needed. Only allow access if the laptop
                    shows this ID.
                  </p>
                  <code className="select-all text-t1 tracking-wide">{id}</code>
                </Action>
                <Action number={3} title="Enter the private code">
                  <p>
                    Leave the helper open. Pairing grants this Mac ongoing SSH
                    access.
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
                      className="w-full text-t1 text-center tabular-nums text-2xl tracking-[.35em] border border-line-2 bg-bg rounded-md py-2"
                      placeholder="000000"
                    />
                  </label>
                </Action>
              </ol>
              <Button
                size="md"
                variant="solid"
                className="h-11"
                disabled={busy || code.length !== 6}
                onClick={() => run("pair", code)}
              >
                {busy ? "Connecting…" : "Pair and check"}
              </Button>
            </>
          )}
          {ssh && (
            <>
              <label className="grid gap-1.5">
                {tail ? "Linux user and Tailscale address" : "Server address"}
                <input
                  value={host}
                  disabled={busy}
                  aria-label="SSH host"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={!!host && !valid}
                  aria-describedby="host-hint"
                  placeholder={
                    tail ? "sam@100.101.102.103" : "sam@192.168.1.42"
                  }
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
                    : tail
                      ? "Use user@100.x.x.x or user@name with MagicDNS."
                      : "SSH alias or user@host. No passwords."}
                </span>
              </label>
              {!report && (
                <details className="text-sm text-t2">
                  <summary className="cursor-pointer">
                    {tail
                      ? "Check SSH over Tailscale"
                      : "First time using SSH?"}
                  </summary>
                  <div className="grid gap-2 mt-3">
                    {tail ? (
                      <p>
                        Use your existing SSH key over Tailscale. Both devices
                        must be online and your tailnet must allow SSH on port
                        22. No router changes or USB pairing needed.
                      </p>
                    ) : (
                      <p>
                        On Linux, use <code>whoami</code> and{" "}
                        <code>hostname -I</code> to find your username and
                        private address.
                      </p>
                    )}
                    {tail && (
                      <p>
                        Using{" "}
                        <a
                          className="underline"
                          target="_blank"
                          rel="noreferrer"
                          href="https://tailscale.com/docs/features/tailscale-ssh"
                        >
                          Tailscale SSH
                        </a>{" "}
                        instead? Check your tailnet’s access rules and complete
                        any sign-in in Terminal. Verify the Tailscale SSH
                        identity separately from OpenSSH.
                      </p>
                    )}
                    <p>
                      For OpenSSH, verify the host fingerprint on Linux first.
                      For ED25519, run
                    </p>
                    <Command value="ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub" />
                    {valid && (
                      <>
                        <p>
                          In Mac Terminal, check the fingerprint before
                          accepting. Stop on a mismatch. After a successful
                          login, type exit.
                        </p>
                        <Command value={"ssh " + host} />
                      </>
                    )}
                    <p>
                      Logios needs noninteractive access.{" "}
                      {tail
                        ? "If the name fails, try your Tailscale IP."
                        : "For a paired machine, use its exact user@address in Logios. To pair on your home network, choose Change method → I already have Linux."}
                    </p>
                  </div>
                </details>
              )}
              {tail && !report && (
                <p className="text-sm text-t2">
                  Use an existing SSH key or authorized Tailscale SSH.
                </p>
              )}
              {report && <Findings data={report} />}
              {bridge && !report && (
                <Button
                  size="md"
                  className="h-10"
                  disabled={!valid || busy}
                  onClick={() => run("check", host)}
                >
                  {busy ? "Checking…" : "Check connection and hardware"}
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
      </GuideProgress>
      <AgentTask
        key={stage + host + !!report}
        stage={stage}
        host={host}
        report={report}
      />
    </>
  );
}
