export type Route = "home" | "mail" | "code" | "machines";

/* ---------------- Mail ---------------- */

export type MailBucket = "needs" | "fyi";
export type MailState = "open" | "archived" | "sent" | "snoozed";

export interface Mail {
  id: string;
  from: string;
  address: string;
  /** Automated sender (Moneybird, Hostinger…). Rendered with a square avatar. */
  service?: boolean;
  subject: string;
  receivedAt: number;
  /** One or two sentences written by Hermes. */
  summary: string;
  /** Key points written by Hermes, shown above the reply. */
  brief: string[];
  /** The original message text. */
  body: string;
  /** Reply drafted by Hermes. Absent when the mail needs a decision instead. */
  draft?: string;
  /** A two-way choice instead of a reply (e.g. let a domain expire). */
  decision?: { primary: string; primaryDone: string; secondary: string; secondaryDone: string };
  /** Short deadline/amount flag: "Due Mon", "€2,400". */
  tag?: { label: string; tone: "warn" | "neutral" };
  bucket: MailBucket;
  state: MailState;

  /* ---- Present when the mail comes from Logios (live mode) ---- */
  /** Mailbox name, e.g. "Atlas - Support". */
  mailbox?: string;
  /** Project the mailbox belongs to: Atlas, Notes, Personal. */
  project?: string;
  /** Link to this conversation in Logios. */
  url?: string;
  /** Number of messages in the conversation. */
  count?: number;
  /** Newsletter / bulk mail. */
  bulk?: boolean;
  /** The conversation, oldest first. Loaded when the mail is opened. */
  messages?: MailMessage[];
  /** True once `messages` (and any cached brief) have been fetched. */
  loaded?: boolean;
  /** Where Hermes is with reading this mail. `brief` is empty until "ready". */
  briefState?: "idle" | "loading" | "ready" | "error";
  /** The draft has been handed to Logios, where it waits to be sent. */
  draftSaved?: boolean;
  /** Hermes is writing (or rewriting) the reply right now. */
  drafting?: boolean;
}

export interface MailMessage {
  id: string;
  kind: "incoming" | "outgoing" | "note" | "draft";
  sender: string;
  at: number;
  /** Plain text. */
  text: string;
}

/** One thing Hermes thinks actually needs him, picked out of the inbox. */
export interface DigestItem {
  /** Mail id; the mail is always in `mails` while the item is shown. */
  id: string;
  title: string;
  /** What he has to do about it. */
  why: string;
  kind: "reply" | "money" | "deadline" | "appointment" | "other";
  due?: number;
  from?: string;
  project?: string;
  url?: string;
}

/** Hermes's briefing: what matters in the inbox right now. */
export interface Digest {
  at: number;
  headline: string;
  items: DigestItem[];
  /** One sentence on what everything else is. */
  rest?: string;
}

/** Mail Hermes dealt with on its own, grouped by kind. */
export interface HandledGroup {
  entries?: {id:string;from:string;subject:string;project:string}[];
  id: string;
  label: string;
  detail: string;
  count: number;
  senders: string[];
}

/* ---------------- Code (T3 Code threads) ---------------- */

export type ThreadStatus = "running" | "waiting" | "finished";

export interface Thread {
  id: string;
  title: string;
  project: string;
  /** Provider id, see lib/providers.ts. */
  provider: string;
  model: string;
  status: ThreadStatus;
  settled: boolean;
  startedAt: number;
  updatedAt: number;
  /** Why it is waiting: "needs your reply", "PR #43 to review". */
  note?: string;
  pr?: number;
  /** Sub-agent of another thread. */
  parentId?: string;
  tokens: number;
  /** Machine id the thread runs on (live mode). */
  machine?: string;
  /** Opens the thread in T3 Code. */
  url?: string;
}

export interface UsageDay {
  /** Start of day, ms. */
  date: number;
  /** Tokens per provider id. */
  tokens: Record<string, number>;
  threadsStarted: number;
}

export interface ProjectUsage {
  project: string;
  tokens: number;
}

/* ---------------- Subscriptions and limits ---------------- */

export interface LimitWindow {
  id: string;
  /** "Session", "Weekly", "Monthly". */
  label: string;
  /** Length of the window in hours (5, 168, 720…). */
  hours: number;
  /** 0..1 */
  used: number;
  /** 0 when the window hasn't started (a session nobody has used yet). */
  resetsAt: number;
}

export interface Subscription {
  id: string;
  /** Provider id from the catalog, or "custom:<slug>". */
  provider: string;
  name: string;
  plan: string;
  /** Series colour, also used for this provider in charts. */
  color: string;
  /** Monthly price in the user's currency, if known. */
  price?: number;
  renewsAt?: number;
  paused?: boolean;
  /**
   * False when there is no live usage feed for this subscription: the plan is
   * known but `used` on its windows is not. Show that plainly, never a number.
   */
  connected?: boolean;
  /** Found automatically from T3 Code's sign-ins; plan and usage follow the provider. */
  detected?: boolean;
  /** When the usage numbers were last checked with the provider. */
  checkedAt?: number;
  /** One-off limit resets the provider has given him and he hasn't used. */
  resets?: number;
  windows: LimitWindow[];
}

/* ---------------- Machines (Tailscale) ---------------- */

export interface MachineStats {
  cpuFraction?: number;
  uptimeSec: number;
  /** 1, 5 and 15 minute load averages. */
  load: [number, number, number];
  cores: number;
  memUsed: number;
  memTotal: number;
  diskUsed: number;
  diskTotal: number;
  battery?: { percent: number; charging: boolean };
  tempC?: number;
  /** When these numbers were taken. Stale if the machine stopped reporting. */
  reportedAt: number;
}

export interface Service {
  id: string;
  name: string;
  /** What it is or where it listens: "Mail · :8080". */
  detail?: string;
  status: "up" | "down" | "unknown";
  latencyMs?: number;
  url?: string;
}

export interface Session {
  id: string;
  kind: "t3" | "hermes" | "ssh";
  title: string;
  /** "language app · Opus 5.5", "Telegram", "from 192.0.2.1". */
  detail?: string;
  status: "running" | "waiting" | "idle";
  since: number;
  url?: string;
}

export interface Machine {
  id: string;
  name: string;
  os: string;
  kind: "server" | "laptop" | "phone" | "other";
  /** One of the two machines the board watches closely (the Mac, the Linux server). */
  primary: boolean;
  /** This is the machine the board itself runs on. */
  self?: boolean;
  online: boolean;
  lastSeen?: number;
  ip: string;
  dns?: string;
  /** How this device is reached from the board's host. */
  connection?: "direct" | "relay" | "idle";
  /** Relay region when not direct, e.g. "ams". */
  relay?: string;
  rxBytes?: number;
  txBytes?: number;
  tailscale?: string;
  keyExpiry?: number;
  exitNode?: boolean;
  stats?: MachineStats;
  services?: Service[];
  sessions?: Session[];
}

/** Health of one data source behind the board. */
export interface SourceState {
  ok: boolean;
  message?: string;
  at: number;
}
export type SourceId = "mail" | "hermes" | "t3" | "tailscale" | "mac";

/* ---------------- Chat ---------------- */

export type ChatPart =
  | { type: "text"; text: string }
  | { type: "mails"; mailIds: string[]; more?: number }
  | { type: "threads"; threadIds: string[]; more?: string }
  | { type: "limit"; subscriptionId: string; windowId: string };

export interface ChatMessage {
  /** Describes the request after a reload without saving the uploaded photo. */
  request?: { kind: "text"; model: string } | { kind: "photo" } | { kind: "approval" };
  mail?: {
    coverage?: string;
    confirm?: boolean;
    open?: "code" | "setup" | "services" | "home" | "machines" | "access" | "mail" | "alerts" | "schedule";
    goal?: string;
    gaps?: string[];
    more?: boolean;
    readMore?: boolean;
    statusAction?: "Mark done" | "Reopen";
    statusChange?: { ids: string[]; state: "open" | "done" };
    undoDone?: boolean;
    canMarkDone?: boolean;
    results?: {sent?: boolean; canMarkDone?: boolean; mailbox?: string; subject: string; from: string; folder: string}[];
    allow?: string;
    drafts?: {id: string; to: string; subject: string; preview?: string}[];
  };
  id: string;
  role: "me" | "hermes";
  parts: ChatPart[];
  at: number;
  /** Hermes is still writing this message; the text part grows. */
  streaming?: boolean;
  /** What Hermes is doing right now ("Running terminal"), while streaming. */
  activity?: string;
  /** The reply failed; the text part holds the reason. */
  error?: boolean;
  /** Arrived on its own (a Hermes cron job, a script): where it came from, e.g. the job name. */
  title?: string;
  /** The server's name for the reply this message asked for or is; lets a reload pick it up again. */
  runId?: string;
}

/** A message Hermes sent without being asked (scheduled jobs, scripts). */
export interface FeedMessage {
  id: string;
  at: number;
  title?: string;
  source: "cron" | "api";
  /** Markdown, with `MEDIA:` lines for images and ```html-render blocks. */
  text: string;
}

export interface Toast {
  id: string;
  message: string;
  undo?: () => void;
  /** Optional link shown as a button, e.g. "Open Logios". */
  link?: { label: string; href: string };
}
