import type { IntegrationItem } from "./Integration";

export const agentSteps = ["agent", "configure", "review"] as const;
export type AgentStep = (typeof agentSteps)[number];
export type Plan = {
  choices: Record<string, string>;
  host: string;
  starter: boolean;
};
export const emptyPlan: Plan = { choices: {}, host: "", starter: false };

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
const options = {
  existing: "Connect existing service",
  mac: "Install on this Mac",
  ssh: "Install on Linux server",
  apple: "Apple Intelligence on this Mac",
  provider: "Use a connected model",
  local: "Whisper on this Mac",
  read: "Read-only inbox",
  send: "Replies from a trusted iPhone",
  chat: "Help me choose a model",
  ollama: "Chat with Ollama",
  hermes: "Chat through Hermes",
  compatible: "OpenAI-compatible chat",
  link: "Website shortcut",
  health: "Health check",
  json: "JSON data card",
  template: "Import a plugin template",
};
type Method = keyof typeof options;
const special: Record<string, Method[]> = {
  models: ["chat", "ollama", "hermes", "compatible"],
  writing: ["apple", "provider"],
  mail: ["read", "send"],
  speech: ["local", "existing"],
  custom: ["link", "health", "json", "template"],
};

const shortDescriptions: Record<string, string> = {
  compatible: "LM Studio or a hosted API",
  github: "Review pull requests",
  gitea: "Self-hosted Git repositories",
  restic: "Track recent backups",
  proxmox: "Virtual machines and containers",
  homeassistant: "Smart devices and sensors",
  kuma: "Monitor service uptime",
  enkrio: "Tasks and checklists",
  custom: "Link, health check or JSON card",
};
const order = [
  "models",
  "writing",
  "speech",
  "ollama",
  "hermes",
  "compatible",
  "mail",
  "enkrio",
  "vikunja",
  "github",
  "gitea",
  "n8n",
  "homeassistant",
  "kuma",
  "restic",
  "proxmox",
  "custom",
];
export function tools(items: IntegrationItem[]) {
  // Only catalog entries. Saved cards can have private or untrusted names.
  return [
    {
      id: "models",
      name: "AI chat",
      card: false,
      detail: "Choose a chat model",
    },
    {
      id: "writing",
      name: "Typo Bouncer",
      card: false,
      detail: "Proofread selected text",
    },
    ...items
      .filter((item) => !item.id.startsWith("custom-"))
      .map(({ id, name, form, detail }) => ({
        id,
        name: id === "custom" ? "Custom plugin" : name,
        detail: shortDescriptions[id] ?? form?.detail ?? detail,
        card: !!form,
      })),
  ]
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .map((tool) => {
      const methods: Method[] = [...(special[tool.id] ?? ["existing"])];
      if (profiles[tool.id]) methods.push("mac", "ssh");
      return {
        ...tool,
        methods: methods.map((value) => ({ value, label: options[value] })),
      };
    });
}
export type Tool = ReturnType<typeof tools>[number];

// Match installer.remote.validate_host. No URLs, shell options or credentials.
export function validHost(host: string) {
  return (
    host.length <= 255 &&
    /^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(host)
  );
}

export function prepare(plan: Plan, catalog: Tool[]) {
  const selected = catalog.flatMap((tool) => {
    const method = tool.methods.find((m) => m.value === plan.choices[tool.id]);
    return method ? [{ ...tool, method }] : [];
  });
  const targets = (["mac", "ssh"] as const).flatMap((target) => {
    const services = [
      ...new Set(
        selected
          .filter((t) => t.method.value === target)
          .map((t) => profiles[t.id]),
      ),
    ];
    return services.length ? [{ target, services }] : [];
  });
  const remote = targets.some((t) => t.target === "ssh");
  const ai = targets.some((t) => t.services.includes("ai"));
  const cards = selected.filter((t) => t.card).map((t) => t.id);
  const valid = selected.length > 0 && (!remote || validHost(plan.host));
  return { selected, targets, remote, ai, cards, valid };
}

export function instructions(
  plan: Plan,
  prepared: ReturnType<typeof prepare>,
  port: string,
) {
  const { selected, targets, remote, ai, cards, valid } = prepared;
  if (!valid) return "";
  const commands = targets.map(({ target, services }) => {
    const host = target === "ssh" ? " --ssh " + plan.host : "";
    const models =
      plan.starter && services.includes("ai") ? " --starter-models" : "";
    return (
      "python3 logios.py agent plan" +
      host +
      " --services " +
      services.join(",") +
      models
    );
  });
  const has = (id: string) => selected.some((t) => t.id === id);
  return [
    "Set up these choices for my Logios Mac app. Use the answers below and ask only about missing details. Confirm the target and your access first.",
    ...selected.map(({ name, method }) => "- " + name + " · " + method.label),
    "Keep my current Mac dashboard and existing connections. Explain changes, licenses, downloads and costs. Wait for my approval before making changes or downloading anything. Never request secrets in chat or display keys, tickets or private links. I will sign in privately in Settings.",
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
    has("writing") &&
      "Use Writing Model in the Mac menu. For a connected model, verify Ollama or an OpenAI-compatible endpoint before sending text.",
    has("models") &&
      "Use AI defaults and verify one real chat reply with my approval.",
    has("mail") &&
      "Never send mail during setup. Replies require a trusted iPhone.",
    has("restic") &&
      "Do not stop services or run backups without separate confirmation.",
    "Test each choice with me and report what works, what needs my input and anything still unverified.",
  ]
    .filter(Boolean)
    .join("\n");
}
