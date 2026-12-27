import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  tools,
  setupTasks,
  resolveSetup,
  initialMethod,
  currentPlan,
  suggestedPlan,
  privateDraft,
  setupGoal,
  hasSetupSecret,
  loginAddress,
  validHost,
  chooseTool,
  withoutServer,
  prepare,
  setupCommands,
  instructions,
  emptyPlan,
} from "../src/app/agentPlan.ts";

const forms = JSON.parse(
  readFileSync(new URL("../server/catalog.json", import.meta.url)),
);
const catalog = tools([
  ...Object.entries(forms).map(([id, form]) => ({ id, form, name: form.name })),
  ...["hermes", "ollama", "compatible", "n8n", "speech", "mail"].map((id) => ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
  })),
  { id: "custom-example", name: "Private saved card", detail: "Account name" },
]);
const prompt = (values) => {
  const plan = { ...emptyPlan, server: true, ...values };
  return instructions(plan, prepare(plan, catalog), "55555");
};

test("Only working, complete services are marked connected", () => {
  for (const flags of [
    {},
    { partial: true },
    { paused: true },
    { needsKey: true },
  ]) {
    const service = tools([
      { id: "mail", name: "Mail", status: "up", ...flags },
    ]).find((t) => t.id === "mail");
    assert.equal(service.ready, !Object.keys(flags).length);
  }
});

test("Plan only installable profiles and deduplicate the AI stack per machine", () => {
  const choices = Object.fromEntries(catalog.map((t) => [t.id, "ssh"]));
  const result = prompt({ choices, host: "home-server", starter: true });
  const commands = result
    .split("\n")
    .filter((line) => line.startsWith("python3 logios.py agent plan"));
  assert.equal(commands.length, 1);
  assert.match(
    commands[0],
    /--ssh home-server --services .* --starter-models --new-only$/,
  );
  assert.deepEqual(
    commands[0].split("--services ")[1].split(" ")[0].split(",").sort(),
    [
      "ai",
      "automation",
      "gitea",
      "homeassistant",
      "kuma",
      "restic",
      "vikunja",
      "voice",
    ],
  );
  assert.doesNotMatch(
    result,
    /Private saved card|Account name|GitHub|Enkrio|Proxmox VE/,
  );
});

test("Never silently change hosts or include deselected answers", () => {
  const choices = { kuma: "ssh", gitea: "mac" };
  for (const host of [
    "",
    "-o",
    "ssh://example.org",
    "user:password@server",
    "server name",
  ])
    assert.equal(prompt({ choices, host }), "");
  assert.equal(prompt({ choices: {} }), "");
  const existing = prompt({
    choices: {
      github: "existing",
      mail: "read",
      writing: "apple",
      speech: "local",
    },
    host: "old-host",
    starter: true,
  });
  assert.match(existing, /Apple Intelligence/);
  assert.match(existing, /Read-only inbox/);
  assert.match(existing, /Whisper/);
  assert.doesNotMatch(existing, /old-host|--ssh|agent plan|--starter-models/);
});

test("Leaving the server clears installs without scheduling local replacements", () => {
  const plan = {
    server: true,
    host: "home-server",
    starter: true,
    choices: { ollama: "ssh", speech: "ssh", gitea: "mac", github: "existing" },
  };
  const local = withoutServer(plan, catalog);
  assert.equal(local.host, "");
  assert.equal(local.server, false);
  assert.equal(local.starter, false);
  assert.equal(local.choices.speech, "setup");
  assert.deepEqual(prepare(local, catalog).targets, [
    { target: "mac", services: ["gitea"] },
  ]);
  assert.equal(prompt({ ...plan, server: false }), "");
  assert.doesNotMatch(prompt(local), /home-server|--ssh|--starter-models/);
});

test("Choosing a chat model includes its connection without scheduling a download", () => {
  const plan = { ...emptyPlan, choices: { models: "ollama" } };
  const result = prepare(plan, catalog);
  assert.deepEqual(
    result.selected.map((t) => t.id),
    ["models", "ollama"],
  );
  assert.deepEqual(result.targets, []);
  assert.deepEqual(
    prepare({ ...plan, choices: { models: "chat" } }, catalog).selected.map(
      (t) => t.id,
    ),
    ["models"],
  );
});

test("Email and chat can share or split providers without adding installations", () => {
  const plan = { ...emptyPlan, choices: { models: "hermes", email: "ollama" } };
  const result = prompt(plan);
  assert.match(result, /AI chat · Hermes/);
  assert.match(result, /Mail in chat · Ollama/);
  assert.match(result, /Mail · Read-only inbox/);
  assert.doesNotMatch(result, /--services/);
  const external = chooseTool(plan, catalog, "email", "compatible");
  assert.match(prompt(external), /Mail in chat · OpenAI-compatible/);
  assert.doesNotMatch(prompt(external), /Ollama/);
  const shared = chooseTool(plan, catalog, "email", "hermes");
  assert.equal(
    prepare(shared, catalog).selected.filter((t) => t.id === "hermes").length,
    1,
  );
  assert.match(prompt(shared), /tools disabled/);
  const withoutMail = chooseTool(shared, catalog, "mail");
  assert.match(prompt(withoutMail), /AI chat · Hermes/);
  assert.doesNotMatch(prompt(withoutMail), /Mail in chat|Mail ·/);
  assert.doesNotMatch(prompt(chooseTool(plan, catalog, "ollama")), /Ollama/);
});

test("Reuse only the provider from each active task", () => {
  const plan = currentPlan({
    routes: { chat: "hermes", mail: "local:private-model", vision: "off" },
  });
  assert.deepEqual(plan.choices, { models: "hermes", email: "ollama" });
  assert.doesNotMatch(prompt(plan), /private-model|--services/);
  assert.deepEqual(
    currentPlan({ routes: { chat: "off", mail: "compatible:other" } }).choices,
    { email: "compatible" },
  );
});

test("Only explicitly selected tasks mention ChatGPT in the handoff", () => {
  const local = {
    ...emptyPlan,
    choices: { models: "hermes", email: "ollama" },
  };
  assert.doesNotMatch(prompt(local), /ChatGPT/);
  const split = chooseTool(local, catalog, "email", "chatgpt");
  assert.match(prompt(split), /Mail in chat · ChatGPT plan/);
  assert.match(prompt(split), /AI chat · Hermes/);
  assert.match(prompt(split), /privately in AI defaults/);
  assert.doesNotMatch(prompt(split), /--services|Ollama/);
  assert.deepEqual(
    currentPlan({ routes: { chat: "hermes", mail: "chatgpt:account:model" } })
      .choices,
    split.choices,
  );
});

test("Manual steps keep stack ports separate and target each command explicitly", () => {
  const plan = {
    ...emptyPlan,
    server: true,
    host: "sam@laptop",
    starter: true,
    choices: { speech: "ssh", ollama: "mac", gitea: "existing" },
  };
  const commands = (p) => setupCommands(p, prepare(p, catalog));
  const [mac, linux] = commands(plan);
  assert.equal(
    mac.check,
    "python3 logios.py agent plan --services ai --starter-models --new-only",
  );
  assert.equal(
    linux.check,
    "python3 logios.py agent plan --ssh sam@laptop --port 19887 --n8n-port 19679 --services voice --new-only",
  );
  for (const step of [mac, linux]) {
    assert.equal(step.install, step.check.replace("agent plan", "agent apply"));
    assert(!JSON.stringify(step).includes("gitea"));
  }
  assert.equal(linux.status, "python3 logios.py agent status --ssh sam@laptop");
  assert.equal(linux.connect, "python3 logios.py connect --ssh sam@laptop");
  assert.deepEqual(commands({ ...plan, host: "" }), []);
  assert.deepEqual(commands({ ...plan, choices: { gitea: "existing" } }), []);
});

test("simple Terminal logins preserve aliases and reject extra arguments", () => {
  assert.equal(loginAddress("ssh workshop"), "workshop");
  assert.equal(
    loginAddress("  ssh sam@100.101.102.103  "),
    "sam@100.101.102.103",
  );
  assert.equal(
    loginAddress("sam@workshop.tailnet.ts.net"),
    "sam@workshop.tailnet.ts.net",
  );
  for (const raw of [
    "ssh -p 2222 workshop",
    "ssh name@host ls",
    "ssh name@host; id",
    "ssh user:password@srv",
    "ssh server\nother",
  ]) {
    assert(!validHost(loginAddress(raw)));
  }
});

test("Guided providers and AI suggestions schedule no installs or sending", () => {
  for (const task of ["hermes", "ollama", "compatible"]) {
    const plan = { ...emptyPlan, choices: { models: task } };
    assert.equal(prepare(plan, catalog).selected[1].method.value, "setup");
    assert.doesNotMatch(prompt(plan), /existing service|agent apply/i);
  }
  const original = {
    ...emptyPlan,
    server: true,
    host: "workshop",
    choices: { models: "ollama" },
  };
  const proposed = suggestedPlan(
    original,
    catalog,
    [
      "chat",
      "inbox",
      "email-summaries-and-drafts",
      "notifications",
      "gitea",
      "custom-private",
    ],
    "chatgpt:account:model",
  );
  assert.deepEqual(proposed.choices, {
    models: "ollama",
    mail: "read",
    email: "chatgpt",
    notifications: "alerts",
    gitea: "setup",
  });
  assert.equal(proposed.host, "workshop");
  assert.deepEqual(prepare(proposed, catalog).targets, []);
  assert.deepEqual(original.choices, { models: "ollama" });
  assert.doesNotMatch(prompt(proposed), /account:model|agent apply/);
});

test("A Linux default follows new services while saved connections and overrides stay put", () => {
  const plan = { ...emptyPlan, host: "lab", server: true, defaultServer: true };
  const get = (id) => catalog.find((tool) => tool.id === id);
  assert.equal(initialMethod(plan, get("github")), "setup");
  const connected = tools([
    { id: "gitea", name: "Gitea", status: "down" },
  ]).find((t) => t.id === "gitea");
  assert.equal(initialMethod(plan, connected), "setup");
  const proposed = suggestedPlan(
    plan,
    catalog,
    ["gitea", "dictation", "inbox", "chat"],
    "chatgpt:sample",
  );
  assert.deepEqual(prepare(proposed, catalog).targets, [
    { target: "ssh", services: ["voice", "gitea"] },
  ]);
  const split = chooseTool(proposed, catalog, "speech", "mac");
  const tasks = setupTasks(split, catalog, "chatgpt:sample", {
    chat: "off",
    mail: "off",
  });
  assert.deepEqual(tasks, {
    speech: "install",
    gitea: "choose",
    mail: "connect",
    models: "model",
  });
  const resolved = resolveSetup(split, tasks, { ...tasks, gitea: "connect" });
  assert.equal(resolved.choices.gitea, "existing");
  assert.equal(resolved.choices.speech, "mac");
  assert.equal(resolved.host, "lab");
  const install = resolveSetup(split, tasks, { ...tasks, gitea: "install" });
  assert.equal(install.choices.gitea, "ssh");
  assert.deepEqual(
    prepare(withoutServer(proposed, catalog), catalog).targets,
    [],
  );
  for (const reply of [
    { ...tasks, mail: "install" },
    { ...tasks, extra: "connect" },
    { ...tasks, speech: "connect" },
    { gitea: "install" },
    { ...tasks, gitea: "run-command" },
  ])
    assert.throws(() => resolveSetup(split, tasks, reply));
});
test("The assistant respects separate providers, saved routes and draft-only mail consent", () => {
  const plan = {
    ...emptyPlan,
    choices: { models: "chat", email: "chatgpt", mail: "read" },
  };
  const tasks = setupTasks(plan, catalog, "hermes", {
    chat: "local:saved",
    mail: "off",
  });
  assert.deepEqual(tasks, { models: "keep", email: "manual", mail: "connect" });
  assert.equal(
    setupTasks(plan, catalog, "chatgpt:sample", { chat: "off", mail: "off" })
      .email,
    "model",
  );
});

test("server Hermes has its own provider and never pulls implicit local models", () => {
  const values = {
    ...emptyPlan,
    host: "user@lab",
    server: true,
    choices: { hermes: "ssh", speech: "ssh" },
    starter: true,
  };
  const prepareStack = (plan) => setupCommands(plan, prepare(plan, catalog))[0];
  const hosted = prepareStack(values);
  assert.match(hosted.check, /--services voice,hermes --new-only/);
  assert.equal(
    hosted.hermes,
    "python3 logios.py hermes --ssh user@lab --provider nous",
  );
  assert.doesNotMatch(hosted.install, /--starter-models/);
  assert.match(
    prompt({ ...values, hermesProvider: "anthropic" }),
    /hermes --ssh user@lab --provider anthropic/,
  );
  const shared = { ...values, hermesProvider: "nous-chatgpt" };
  assert.equal(prepareStack(shared).hermes, hosted.hermes);
  assert.equal(prepareStack(shared).sharePlan, true);
  assert.equal(hosted.sharePlan, false);
  assert.match(
    prompt(shared),
    /Plan sharing privately.*portal.nousresearch.com/,
  );
  assert.doesNotMatch(
    prompt(shared),
    /--provider nous-chatgpt|openai-codex|--starter-models/,
  );
  const local = prepareStack({ ...values, hermesProvider: "ollama" });
  assert.match(local.install, /--services voice,ai --starter-models/);
  assert.equal(local.hermes, undefined);
  const both = prepareStack({
    ...values,
    choices: { hermes: "ssh", ollama: "ssh" },
  });
  assert.match(both.check, /--services ai --starter-models/);
  assert.equal(both.hermes, undefined);
});

test("Setup keeps account details in the draft and limits inbox presets", () => {
  const goal = "Use me+dev@iCloud.com and https://github.com/demo/private.";
  assert.equal(setupGoal(goal), "Use icloud and GitHub repository");
  const plan = suggestedPlan(emptyPlan, catalog, ["inbox", "github"], "hermes");
  const draft = privateDraft(plan, goal);
  assert.equal(draft.inboxUser, "me+dev@iCloud.com");
  assert.equal(draft.inboxPreset, "icloud");
  assert.equal(draft.githubRepo, "demo/private");
  assert.equal(privateDraft(plan, "Set up Hostinger Mail").inboxPreset, "hostinger");
  assert.equal(suggestedPlan(emptyPlan, catalog, ["hostinger-inbox"], "hermes").inboxPreset, "hostinger");
  const batch = "Set up Hostinger inboxes, a@example.org, b@example.org, A@example.org";
  assert(!setupGoal(batch).includes("@"));
  assert.deepEqual(privateDraft(plan,batch).inboxUsers,["a@example.org","b@example.org"]);
  assert.deepEqual(privateDraft(plan,"Add 15 Hostinger inboxes").inboxUsers,[]);
  assert.equal(privateDraft(plan, "Set up Gmail").inboxPreset, "gmail");
  assert.equal(privateDraft(plan, "user@example.org").inboxPreset, undefined);
  assert.equal(
    privateDraft(plan, "a@gmail.com b@gmail.com").inboxUser,
    undefined,
  );
  assert.equal(privateDraft(emptyPlan, goal).githubRepo, undefined);
  assert.equal(
    suggestedPlan(emptyPlan, catalog, ["unknown-inbox"], "hermes").choices.mail,
    undefined,
  );
  assert.equal(chooseTool(draft, catalog, "mail", "").inboxUser, undefined);
  assert.ok(hasSetupSecret("My password is fake"));
  assert.ok(hasSetupSecret("API key=fixture"));
  assert.ok(!hasSetupSecret("Help me create an app password"));
});
