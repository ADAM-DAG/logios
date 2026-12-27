import type { AI } from "./Models";
import type { IntegrationItem } from "./Integration";

// Plan sharing is an account setting in Nous, not a separate Hermes provider.
export const chatGPTViaNous = "nous-chatgpt";
export const nousSettings =
  "https://portal.nousresearch.com/account-settings?link_highlight=openai";
export function hermesLoginProvider(id: string) {
  return id === chatGPTViaNous ? "nous" : id;
}

export type AgentStep = "start" | "tools" | "configure";
export type Plan = {
  choices: Record<string, string>;
  server: boolean;
  defaultServer?: boolean;
  host: string;
  starter: boolean;
  hermesProvider?: string;
  inboxUser?: string;
  inboxUsers?: string[];
  githubRepo?: string;
  inboxPreset?: "gmail" | "hostinger" | "icloud" | "fastmail";
};
export const emptyPlan: Plan = {
  choices: {},
  server: false,
  host: "",
  starter: false,
};

// Use provider IDs only. Model names and service URLs stay out of the plan.
export function currentPlan(ai?: AI): Plan {
  const choices: Plan["choices"] = {};
  if (ai) {
    for (const [task, route] of [
      ["models", ai.routes.chat],
      ["email", ai.routes.mail],
    ]) {
      const prefix = route.split(":")[0];
      const id = prefix === "local" ? "ollama" : prefix;
      if (providers.includes(id) || id === "chatgpt") choices[task] = id;
    }
  }
  return { ...emptyPlan, choices };
}

// These are the installable profiles in "logios.py agent catalog".
// A connector by itself never implies permission to install its service.
const profiles: Record<string, string> = {
  ollama: "ai",
  hermes: "ai",
  speech: "voice",
  n8n: "automation",
  gitea: "gitea",
  kuma: "kuma",
  vikunja: "vikunja",
  homeassistant: "homeassistant",
  restic: "restic",
};
export function canInstall(id: string) {
  return Object.hasOwn(profiles, id);
}

const options = {
  setup: "Guide me through setup",
  alerts: "Web and service alerts",
  existing: "Use existing service",
  mac: "Docker on this Mac",
  ssh: "Docker on Linux server",
  apple: "Apple Intelligence on this Mac",
  provider: "Use my connected AI model",
  local: "Whisper on this Mac",
  read: "Read-only inbox",
  send: "Send with Mac or iPhone approval",
  chat: "Choose in AI defaults",
  ollama: "Ollama",
  hermes: "Hermes",
  compatible: "OpenAI-compatible",
  chatgpt: "ChatGPT plan",
  link: "Website shortcut",
  health: "Health check",
  json: "JSON data card",
  template: "Import a plugin template",
};
type Method = keyof typeof options;
const special: Record<string, Method[]> = {
  models: ["chat", "hermes", "ollama", "compatible", "chatgpt"],
  email: ["chat", "ollama", "compatible", "hermes", "chatgpt"],
  writing: ["apple", "provider", "chatgpt"],
  mail: ["read", "send"],
  speech: ["local", "setup", "existing"],
  notifications: ["alerts"],
  custom: ["link", "health", "json", "template"],
};

export const aiTools = ["models", "email", "writing", "speech"];
export const providers = ["ollama", "hermes", "compatible"];
export const groups = [
  {
    title: "Everyday tools",
    ids: ["mail", "models", "email", "speech", "writing", "notifications"],
  },
  {
    title: "Tasks and code",
    ids: ["enkrio", "vikunja", "github", "gitea", "n8n", "custom"],
  },
  {
    title: "Home and servers",
    ids: ["homeassistant", "kuma", "restic", "proxmox"],
  },
  { title: "AI providers", ids: providers },
];
const shortDescriptions: Record<string, string> = {
  speech: "Type with your voice.",
  ollama: "Run models locally.",
  hermes: "Use an AI agent.",
  compatible: "LM Studio, llama.cpp or an API.",
  mail: "Connect Gmail or add one or more IMAP inboxes.",
  github: "Review open pull requests.",
  gitea: "Track self-hosted repositories.",
  restic: "Check your last backup.",
  proxmox: "Monitor VMs and containers.",
  homeassistant: "Monitor devices and sensors.",
  kuma: "Track website uptime.",
  enkrio: "View tasks and checklists.",
  vikunja: "Track deadlines.",
  n8n: "Check active workflows.",
  custom: "Add a link, check or API card.",
};
const order = [
  ...new Set([...aiTools, ...providers, ...groups.flatMap((g) => g.ids)]),
];

export function tools(items: IntegrationItem[]) {
  // Only catalog entries. Saved cards can have private or untrusted names.
  return [
    {
      id: "models",
      name: "AI chat",
      card: false,
      detail: "Ask questions and brainstorm.",
    },
    {
      id: "email",
      name: "Mail in chat",
      card: false,
      detail: "Ask about inboxes and review reply drafts in chat.",
    },
    {
      id: "writing",
      name: "Typo Bouncer",
      card: false,
      detail: "Proofread selected text.",
    },
    {
      id: "notifications",
      name: "Notifications",
      card: false,
      detail: "Get service alerts.",
    },
    ...items
      .filter((item) => !item.id.startsWith("custom-"))
      .map(
        ({
          id,
          name,
          form,
          detail,
          status,
          partial,
          paused,
          needsKey,
          installed,
        }) => ({
          configured:
            !!installed ||
            !!paused ||
            !!needsKey ||
            (!!status && status !== "unknown"),
          ready: status === "up" && !partial && !paused && !needsKey,
          id,
          name: id === "custom" ? "Custom plugin" : name,
          detail: shortDescriptions[id] ?? form?.detail ?? detail,
          card: !!form,
        }),
      ),
  ]
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .map((tool) => {
      const methods: Method[] = [
        ...(special[tool.id] ?? ["setup", "existing"]),
      ];
      if (canInstall(tool.id)) methods.push("mac", "ssh");
      const ready = "ready" in tool && tool.ready;
      return {
        ...tool,
        ready,
        configured: "configured" in tool && tool.configured,
        methods: methods.map((value) => ({
          value,
          label:
            ready && value === "setup"
              ? "Use saved connection"
              : options[value],
        })),
      };
    });
}
export type Tool = ReturnType<typeof tools>[number];

// Removing a target must not move any of its pending installs onto the Mac.
export function withoutServer(plan: Plan, catalog: Tool[]): Plan {
  const choices = { ...plan.choices };
  for (const tool of catalog) {
    if (["ssh", "auto"].includes(choices[tool.id])) choices[tool.id] = "setup";
  }
  const next = {
    ...plan,
    choices,
    host: "",
    server: false,
    defaultServer: false,
  };
  return { ...next, starter: plan.starter && prepare(next, catalog).ai };
}

// Accept a pasted login, never flags, credentials, or remote commands.
export function loginAddress(input: string) {
  const clean = input.trim();
  const address = clean.replace(/^ssh[ \t]+/, "");
  return validHost(address) && clean !== "ssh" ? address : input;
}

// Match installer.remote.validate_host. No URLs, shell options or credentials.
export function validHost(host: string) {
  return (
    host.length <= 255 &&
    /^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(host)
  );
}

// Derived connections disappear when their last task is deselected.
// Explicit connections and installation targets always win.
export function effectiveChoices(plan: Plan) {
  const choices = { ...plan.choices };
  for (const id of [choices.models, choices.email]) {
    if (providers.includes(id)) choices[id] ??= "setup";
  }
  if (choices.email) choices.mail ??= "read";
  for (const id of Object.keys(choices)) {
    if (choices[id] === "auto")
      choices[id] =
        plan.server && plan.defaultServer
          ? "ssh"
          : id === "speech"
            ? "local"
            : "setup";
  }
  return choices;
}

// Only unconfigured, installable tools follow the machine preference.
// Keep deliberate per-tool overrides when returning to the picker.
export function initialMethod(plan: Plan, tool: Tool) {
  return plan.defaultServer &&
    plan.server &&
    !tool.ready &&
    !tool.configured &&
    canInstall(tool.id)
    ? "auto"
    : tool.methods[0].value;
}
export function chooseTool(
  plan: Plan,
  catalog: Tool[],
  id: string,
  value?: string,
): Plan {
  const choices = { ...plan.choices };
  if (value) choices[id] = value;
  else {
    delete choices[id];
    if (id === "mail") delete choices.email;
    for (const task of ["models", "email"]) {
      if (choices[task] === id) choices[task] = "chat";
    }
  }
  const next = { ...plan, choices };
  if (!value && id === "mail") {
    delete next.inboxPreset;
    delete next.inboxUser;
    delete next.inboxUsers;
  }
  if (!value && id === "github") delete next.githubRepo;
  if (!prepare(next, catalog).ai) next.starter = false;
  return next;
}

export function prepare(plan: Plan, catalog: Tool[]) {
  const choices = effectiveChoices(plan);
  const selected = catalog.flatMap((tool) => {
    const method = tool.methods.find((m) => m.value === choices[tool.id]);
    return method ? [{ ...tool, method }] : [];
  });
  const targets = (["mac", "ssh"] as const).flatMap((target) => {
    const services = [
      ...new Set(
        selected
          .filter((t) => t.method.value === target)
          .map((t) =>
            t.id === "hermes" &&
            target === "ssh" &&
            choices.ollama !== "ssh" &&
            plan.hermesProvider !== "ollama"
              ? "hermes"
              : profiles[t.id],
          ),
      ),
    ];
    return services.length ? [{ target, services }] : [];
  });
  const remote = targets.some((t) => t.target === "ssh");
  const ai = targets.some((t) => t.services.includes("ai"));
  const cards = selected.filter((t) => t.card).map((t) => t.id);
  const valid =
    selected.length > 0 && (!remote || (plan.server && validHost(plan.host)));
  return { selected, targets, remote, ai, cards, valid };
}

// The CLI subcommand is named "agent" but runs locally without an AI account.
export function setupCommands(
  plan: Plan,
  prepared: ReturnType<typeof prepare>,
) {
  if (!prepared.valid) return [];
  return prepared.targets.map(({ target, services }) => {
    const ssh = target === "ssh" ? " --ssh " + plan.host : "";
    // The SSH tunnel needs its dashboard port free on the Mac too.
    const ports =
      ssh && prepared.targets.length > 1
        ? " --port 19887 --n8n-port 19679"
        : "";
    const models =
      plan.starter && services.includes("ai") ? " --starter-models" : "";
    const flags = ssh + ports + " --services " + services.join(",") + models;
    return {
      host: ssh ? plan.host : "This Mac",
      check: "python3 logios.py agent plan" + flags + " --new-only",
      install: "python3 logios.py agent apply" + flags + " --new-only",
      status: "python3 logios.py agent status" + ssh,
      connect: "python3 logios.py connect" + ssh,
      sharePlan:
        services.includes("hermes") && plan.hermesProvider === chatGPTViaNous,
      hermes: services.includes("hermes")
        ? "python3 logios.py hermes" +
          ssh +
          " --provider " +
          hermesLoginProvider(plan.hermesProvider ?? "nous")
        : undefined,
    };
  });
}

export function instructions(
  plan: Plan,
  prepared: ReturnType<typeof prepare>,
  port: string,
) {
  const { selected, targets, remote, ai, cards, valid } = prepared;
  if (!valid) return "";
  const stacks = setupCommands(plan, prepared);
  const commands = stacks.map((cmd) => cmd.check);
  const signIn = stacks.find((cmd) => cmd.hermes)?.hermes;
  const has = (id: string) => selected.some((t) => t.id === id);
  return [
    "Set up these choices for my Logios Mac app. Use the answers below and ask only about missing details. Confirm the target and your access first.",
    ...selected.map(({ name, method }) => "- " + name + " · " + method.label),
    selected.some((t) => t.method.value === "setup" && !t.ready) &&
      "For each guided service, first ask if it is already installed. Offer setup from scratch or a connection. Confirm the machine and method before installing.",
    has("notifications") &&
      "Help me choose a supported notification device. Leave permissions and test delivery to me.",
    "Reuse running providers. Keep my current Mac dashboard and existing connections. Explain changes, licenses, downloads and costs. Wait for my approval before making changes or downloading anything. Never request secrets in chat or display keys, tickets or private links. I will sign in privately in Settings.",
    (targets.length || cards.length) &&
      "On this Mac, set APP to the absolute path of my running Logios.app. Use Python 3.9+ to extract $APP/Contents/Resources/Logios-Setup.zip into a new private folder. Read AGENTS.md there and work from that folder.",
    cards.length &&
      /^[0-9]{1,5}$/.test(port) &&
      "For Mac cards (" +
        cards.join(", ") +
        "), use python3 logios.py agent services catalog for field names. Check the running Mac app with PORT=" +
        port +
        ' "$APP/Contents/Helpers/logios" service-client list. Use that same port and helper with service-client test ID then save ID, piping approved JSON on stdin. For a new custom card use a fresh, stable custom- ID. Never overwrite an existing card without approval. Leave credentials and template imports to me in Settings. Stop if the session changed and ask for a fresh plan.',
    targets.length &&
      "Plan each Docker stack separately. Each includes its own dashboard.",
    remote &&
      "Keep --ssh " +
        plan.host +
        " on every command for that Linux server. Use existing SSH keys, verify the host and stop if unreachable. Never substitute another machine.",
    ...commands,
    targets.length &&
      "Check resources, ports, existing stacks and plan results. Stop on errors or conflicts. Never drop existing services or reconfigure without separate approval. After a successful plan and my approval, run the matching agent apply with the same flags and verify with agent status on each target. Keep access private. Guide me through the owner-only connect command and check which services can reach the Mac app. Do not expose ports or assume the dashboards sync.",
    signIn &&
      plan.hermesProvider === chatGPTViaNous &&
      "I will link ChatGPT in Nous Portal and enable Plan sharing privately at " +
        nousSettings +
        ". Use the same Nous account for Hermes. I will check model eligibility before saving. Do not select paid alternatives.",
    signIn &&
      "After installing the standalone gateway, leave provider sign-in to me. I will run " +
        signIn,
    ai &&
      "The AI stack includes Ollama and Hermes. " +
        (plan.starter
          ? "Confirm both Qwen model downloads."
          : "Skip starter models."),
    plan.choices.speech === "local" &&
      "Check whisper-cli and ~/.cache/whisper/ggml-small.bin on this Mac. Use Mac only in Dictation.",
    has("speech") &&
      plan.choices.speech !== "local" &&
      "Help me verify a private speech endpoint in Settings and confirm it in the Mac menu before recording.",
    selected.some((t) => t.method.value === "chatgpt") &&
      "I will connect my ChatGPT plan privately in AI defaults. Never request a login link or credentials. Only assign ChatGPT to the tasks I explicitly chose. Leave all other providers unchanged.",
    has("writing") &&
      "Use Writing Model in the Mac menu. Confirm the provider before sending text.",
    has("models") &&
      "Use AI defaults and verify one real chat reply with my approval.",
    has("email") &&
      "In AI defaults, use the same model for chat and mail unless I choose separate providers. Confirm the exact model and destination with me before enabling it. Never fall back to another provider. Use only a synthetic message for testing.",
    plan.choices.email === "hermes" &&
      "For mail, use only a trusted Hermes profile with tools disabled.",
    has("mail") &&
      !has("email") &&
      "Connect the inbox without enabling AI for mail.",
    has("mail") &&
      "For Gmail, guide me through Connect Gmail with Google. For several IMAP inboxes on one provider, prepare a list of addresses only for Add multiple inboxes. Never ask for a password, token or Google JSON.",
    has("mail") &&
      "Do not send mail during setup. Sending requires Mac or trusted iPhone approval.",
    has("restic") &&
      "Do not stop services or run backups without separate confirmation.",
    "Test each choice with me and report what works, what needs my input and anything still unverified.",
  ]
    .filter(Boolean)
    .join("\n");
}

// Suggestions can add a feature to a draft, never select credentials, a machine,
// downloads, sending, or change existing choices. The owner picks actual routes.
export function suggestedPlan(
  plan: Plan,
  catalog: Tool[],
  features: string[],
  model: string,
) {
  const provider = model.split(":")[0];
  const route = provider === "local" ? "ollama" : provider;
  const choices = { ...plan.choices };
  const inboxes = (
    ["gmail", "hostinger", "icloud", "fastmail"] as const
  ).filter((key) => features.includes(key + "-inbox"));
  for (const feature of features) {
    const id =
      feature === "chat"
        ? "models"
        : feature === "email-summaries-and-drafts"
          ? "email"
          : feature === "proofreading"
            ? "writing"
            : feature === "dictation"
              ? "speech"
              : feature === "inbox" ||
                  inboxes.some((key) => feature === key + "-inbox")
                ? "mail"
                : feature;
    const tool = catalog.find((t) => t.id === id);
    if (!tool || choices[id]) continue;
    if (id === "models" || id === "email") {
      choices[id] = tool.methods.some((m) => m.value === route)
        ? route
        : "chat";
    } else {
      choices[id] = initialMethod(plan, tool);
    }
  }
  return {
    ...plan,
    choices,
    ...(inboxes.length === 1 ? { inboxPreset: inboxes[0] } : {}),
  };
}

// Personal values stay in the local draft. Never turn model output into a
// credential destination, an arbitrary service URL or a repository name.
const emailAddress = /[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})/gi;
const githubSlug =
  /\b(?:https?:\/\/github\.com\/|github\s+)([a-z0-9-]+\/[\w.-]+)/gi;
const domains: Record<string, Plan["inboxPreset"]> = {
  "gmail.com": "gmail",
  "googlemail.com": "gmail",
  "icloud.com": "icloud",
  "me.com": "icloud",
  "fastmail.com": "fastmail",
};

export function mailAddresses(source: string) {
  const found = new Map<string, string>();
  for (const [address] of source.matchAll(emailAddress)) {
    const key = address.toLowerCase();
    if (!found.has(key)) found.set(key, address);
  }
  return [...found.values()];
}
export function setupGoal(goal: string) {
  return goal
    .replace(
      emailAddress,
      (_, domain: string) => domains[domain.toLowerCase()] ?? "my inbox",
    )
    .replace(githubSlug, "GitHub repository");
}
export function privateDraft(plan: Plan, goal: string) {
  const next = { ...plan };
  const addresses = Array.from(goal.matchAll(emailAddress));
  if (plan.choices.mail || plan.choices.email) {
    const users = mailAddresses(goal);
    if (/\bhostinger\b/i.test(goal) && !/\bgmail\b/i.test(goal))
      next.inboxPreset = "hostinger";
    if (
      next.inboxPreset !== "gmail" &&
      next.inboxPreset !== "icloud" &&
      !users.some((u) => /(@gmail\.com|@googlemail\.com)$/i.test(u)) &&
      (users.length > 1 ||
        /\b(multiple|bulk|several|\d+)\s+(?:hostinger\s+)?(?:email\s+)?(?:mailboxes|inboxes|addresses|accounts)\b/i.test(
          goal,
        ))
    ) {
      next.inboxUsers = users;
      delete next.inboxUser;
    }
  }
  if ((plan.choices.mail || plan.choices.email) && addresses.length === 1) {
    const [user, domain] = addresses[0];
    next.inboxUser = user;
    next.inboxPreset = domains[domain.toLowerCase()] ?? next.inboxPreset;
  }
  if (plan.choices.mail && !next.inboxPreset && !addresses.length) {
    const named = (
      ["gmail", "hostinger", "icloud", "fastmail"] as const
    ).filter((key) => new RegExp("\\b" + key + "\\b", "i").test(goal));
    if (named.length === 1) next.inboxPreset = named[0];
  }
  const repos = Array.from(goal.matchAll(githubSlug));
  if (plan.choices.github && repos.length === 1)
    next.githubRepo = repos[0][1].replace(/\.$/, "");
  return next;
}
export function hasSetupSecret(text: string) {
  return /\b(password|passcode|secret|api[ _-]?key|token)\s*(?:[:=]|is\s+)|\b(?:sk-|ghp_|github_pat_)[a-zA-Z0-9_-]{10,}/i.test(
    text,
  );
}

// Setup sends just these public tool IDs and modes. The model never chooses
// a host, a URL, a credential, a download or a replacement for a saved route.
export function setupTasks(
  plan: Plan,
  catalog: Tool[],
  model: string,
  routes: AI["routes"],
) {
  const provider = model.split(":")[0].replace(/^local$/, "ollama");
  return Object.fromEntries(
    prepare(plan, catalog).selected.map(({ id, method, ready, configured }) => {
      const value = method.value;
      if (id === "models" || id === "email") {
        const route = routes[id === "models" ? "chat" : "mail"];
        if (value !== "chat" && value !== provider) return [id, "manual"];
        return [id, route === "off" ? "model" : "keep"];
      }
      if (value === "ssh" && plan.choices[id] === "auto" && !configured)
        return [id, "choose"];
      if (value === "mac" || value === "ssh") return [id, "install"];
      if (ready) return [id, "keep"];
      if (value === "setup" && canInstall(id) && !configured)
        return [id, "choose"];
      return [
        id,
        ["setup", "existing", "read", "send"].includes(value)
          ? "connect"
          : "manual",
      ];
    }),
  ) as Record<string, string>;
}

export function resolveSetup(
  plan: Plan,
  tasks: Record<string, string>,
  actions: Record<string, string>,
): Plan {
  const choices = { ...plan.choices };
  if (!actions || Object.keys(actions).length !== Object.keys(tasks).length)
    throw Error("Incomplete setup plan.");
  for (const [id, task] of Object.entries(tasks)) {
    const action = actions[id];
    if (
      task === "choose" &&
      canInstall(id) &&
      (action === "install" || action === "connect")
    ) {
      choices[id] =
        action === "install"
          ? plan.defaultServer
            ? "ssh"
            : "mac"
          : "existing";
    } else if (action !== task || task === "choose")
      throw Error("The plan changed a selection. Please try again.");
  }
  return { ...plan, choices };
}
