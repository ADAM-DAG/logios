const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem("setup");
history.replaceState(null, "", "/");
if (token) sessionStorage.setItem("setup", token);
const docker = document.querySelector("input[value=docker]");
const preview = document.querySelector("input[value=preview]");
const coreChoices = [...document.querySelectorAll("#options input[value]")];
const [hermes, ai, , automation] = coreChoices;
const sharedPlan = "nous-chatgpt";
const nousSettings =
  "https://portal.nousresearch.com/account-settings?link_highlight=openai";
function planSharingHint(id, visible) {
  const box = $(id);
  box.hidden = !visible;
  if (!visible) return;
  if (document.activeElement?.value === sharedPlan)
    requestAnimationFrame(() => box.scrollIntoView({ block: "nearest" }));
  if (box.childElementCount) return;
  const link = document.createElement("a");
  link.href = nousSettings;
  link.target = "_blank";
  link.rel = "noreferrer";
  link.textContent = "Link ChatGPT in Nous Portal ↗";
  box.append(
    link,
    " and enable Plan sharing. Sign in to Hermes with that same Nous account. Check that your GPT model is covered. Other models and tools may cost extra.",
  );
}
function providerChoices(groups) {
  for (const id of ["provider", "agentProvider"]) {
    if ($(id).options.length) continue;
    for (const [label, entries] of Object.entries(groups)) {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const [key, name] of Object.entries(entries)) {
        group.append(new Option(name, key));
        if (key === "nous")
          group.append(
            new Option("ChatGPT subscription via Nous Portal", sharedPlan),
          );
      }
      $(id).append(group);
    }
  }
}
for (const id of ["options", "agentServices"]) {
  const local = $(id).querySelector('input[value="ai"]');
  const hosted = $(id).querySelector('input[value="hermes"]');
  $(id).addEventListener("input", (event) => {
    if (event.target === local && local.checked) hosted.checked = false;
    if (event.target === hosted && hosted.checked) {
      local.checked = false;
      $(id === "options" ? "starter" : "agentStarter").checked = false;
    }
  });
}
let choices = coreChoices;
let host,
  method = "local",
  busy = false;
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg"),
    use = document.createElementNS(ns, "use");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 24 24");
  use.setAttribute("href", "/icons.svg#" + name);
  svg.append(use);
  return svg;
}
for (const el of document.querySelectorAll("[data-icon]"))
  el.replaceWith(icon(el.dataset.icon));
function rows(list, entries) {
  list.replaceChildren(
    ...entries.map(([key, value, symbol, status]) => {
      const row = document.createElement("div"),
        title = document.createElement("dt"),
        detail = document.createElement("dd");
      if (symbol) title.append(icon(symbol));
      title.append(key);
      detail.textContent = value;
      if (status) detail.className = status;
      row.append(title, detail);
      return row;
    }),
  );
}
async function api(path, body = {}) {
  const response = await fetch("/" + path, {
    method: "POST",
    headers: { "X-Setup": token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error();
  return response.json();
}
function fail() {
  $("failure").hidden = false;
  $("failure").scrollIntoView({ block: "nearest" });
  $("check").hidden = true;
  $("failure").querySelector("span").textContent =
    "Can’t reach setup. Check the launcher or SSH connection. If setup closed, reopen the launcher.";
  $("open").disabled = $("stop").disabled = busy = false;
  select();
}
function appChoices() {
  for (const id of ["appChoices", "agentChoices"]) {
    const target = $(id);
    if (target.childElementCount) continue;
    for (const [key, app] of Object.entries(host.apps)) {
      const label = document.createElement("label"),
        title = document.createElement("span"),
        detail = document.createElement("small"),
        input = document.createElement("input");
      input.type = "checkbox";
      input.value = key;
      title.append(app.name);
      detail.textContent = app.detail;
      title.append(detail);
      label.append(icon(app.icon), title, input);
      target.append(label);
    }
  }
  choices = [...coreChoices, ...document.querySelectorAll("#appChoices input")];
  rows(
    $("appTerms"),
    Object.values(host.apps).map((app) => [
      app.name,
      app.version + " · " + app.license,
    ]),
  );
}
function firstRun(apps, backup) {
  const card = $("firstRun");
  card.replaceChildren();
  card.hidden = !apps || !Object.keys(apps).length;
  if (card.hidden) return;
  const heading = document.createElement("h2");
  heading.textContent = "Finish app setup";
  card.append(heading);
  for (const [id, app] of Object.entries(apps)) {
    const row = document.createElement("div"),
      title = document.createElement("span"),
      note = document.createElement("small");
    row.className = "appLaunch";
    title.textContent = app.name;
    note.textContent = app.guide;
    title.append(note);
    row.append(icon(app.icon), title);
    if (app.port) {
      const link = document.createElement("a");
      link.href = `http://${id}-${app.port}.localhost:${app.port}/`;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.append("Open", icon("ArrowUpRight"));
      link.setAttribute("aria-label", "Open " + app.name);
      row.append(link);
    } else if (id === "restic") {
      const button = document.createElement("button");
      note.setAttribute("role", "status");
      const applyBackup = (state) => {
        if (state?.state === "running") {
          button.disabled = $("open").disabled = true;
          button.textContent = "Backing up…";
          note.textContent =
            "Keep this window and Terminal open while Logios saves the stack and restarts services.";
        } else if (state?.state === "done") {
          button.disabled = true;
          $("open").disabled = false;
          button.textContent = "Backed up";
          note.textContent =
            state.warning ||
            "Stack saved at " +
              new Date(state.latest).toLocaleTimeString() +
              " · " +
              state.volumes +
              (state.volumes === 1 ? " volume" : " volumes") +
              " and settings. Store restic.key separately and keep an off-site copy.";
        } else if (state?.state === "failed") {
          button.disabled = $("open").disabled = false;
          button.textContent = "Retry backup";
          note.textContent =
            "Check that services restarted. Check the original restic.key and available space before retrying.";
        } else {
          button.disabled = $("open").disabled = false;
          button.textContent = "Back up stack";
        }
      };
      const pollBackup = async () => {
        try {
          const s = await api("status");
          applyBackup(s.backup);
          if (s.backup?.state === "running")
            setTimeout(() => void pollBackup(), 1500);
        } catch {
          applyBackup({ state: "failed" });
        }
      };
      applyBackup(backup);
      if (backup?.state === "running")
        setTimeout(() => void pollBackup(), 1500);
      button.onclick = async () => {
        if (
          !confirm(
            "Back up the full Logios stack? Running services will stop during the backup and restart afterwards. Wait for active workflows to finish first. Large models can take time and disk space.",
          )
        )
          return;
        applyBackup({ state: "running" });
        try {
          await api("backup");
          setTimeout(() => void pollBackup(), 1500);
        } catch {
          applyBackup({ state: "failed" });
        }
      };
      row.append(button);
    }
    card.append(row);
  }
}
function changed() {
  return (
    host.existing &&
    choices.some((x) => x.checked !== host.selected.includes(x.value))
  );
}
function select() {
  if (!host) return;
  const stack = docker.checked;
  $("providerRow").hidden = !hermes.checked;
  planSharingHint(
    "planSharing",
    hermes.checked && $("provider").value === sharedPlan,
  );
  $("starterRow").hidden = !ai.checked;
  $("ports").hidden = !stack || host.existing || host.remote;
  $("n8nRow").hidden = !automation.checked;
  $("stop").hidden = !stack || !host.existing;
  $("reports").hidden = !preview.checked || !host.t3;

  $("options").hidden = !stack;
  $("appCard").hidden = !stack;
  const selected = choices.slice(coreChoices.length).filter((x) => x.checked);
  $("appCount").textContent = selected.length
    ? selected.length + " selected"
    : "";
  $("appsPortRow").hidden = !selected.some((x) => x.value !== "restic");
  const count = coreChoices.filter((x) => x.checked).length;
  $("count").textContent = count ? count + " selected" : "";
  const names = {
    hermes: "Hermes · " + $("provider").selectedOptions[0].textContent,
    ai: "Local AI",
    voice: "Dictation",
    automation: "Automations",
  };
  const enabled = stack
    ? choices
        .filter((x) => x.checked)
        .map((x) => names[x.value] ?? host.apps[x.value].name)
    : [];
  if (stack && ai.checked && $("starter").checked)
    enabled.splice(1, 0, "Starter models");
  if (preview.checked && host.t3 && $("t3").checked)
    enabled.push("T3 activity");
  $("summary").textContent =
    !stack && !preview.checked
      ? "No runtime available"
      : [stack ? "Docker dashboard" : "Dashboard", ...enabled].join(" · ");
  $("install").disabled = busy || !(stack || preview.checked);
  $("install").querySelector("span").textContent =
    !stack && preview.checked
      ? "Start dashboard"
      : host.existing
        ? changed()
          ? "Apply changes"
          : "Start Logios"
        : "Install Logios";
  const removed = choices
    .filter((x) => !x.checked && host.selected.includes(x.value))
    .map((x) => names[x.value] ?? host.apps[x.value].name);
  $("hint").textContent =
    !stack && !preview.checked
      ? host.remote
        ? "Check the requirements for this server below."
        : "Check System details or choose SSH server."
      : !stack
        ? "Runs in this terminal until you close it."
        : changed() && removed.length
          ? removed.join(", ") + " will stop. Saved data stays on this machine."
          : host.existing
            ? "Uses your existing configuration and data."
            : host.remote
              ? "Installs on the connected server."
              : "Installs on this device. Docker keeps running in the background.";
  const board = $("boardPort").valueAsNumber,
    n8n = $("automationPort").valueAsNumber;
  const duplicate = stack && automation.checked && board === n8n;
  $("automationPort").setCustomValidity(
    duplicate ? "Use a different port for n8n." : "",
  );
  const apps = $("appsPort").valueAsNumber;
  const webIds = Object.keys(host.appPorts);
  $("appsPort").setCustomValidity(
    selected.some(
      (x) =>
        webIds.includes(x.value) &&
        [board, ...(automation.checked ? [n8n] : [])].includes(
          apps + webIds.indexOf(x.value),
        ),
    )
      ? "An app would use an occupied port. Choose a different starting port."
      : "",
  );
  $("portSummary").textContent = stack
    ? "Dashboard " +
      (board || "–") +
      (automation.checked ? " · n8n " + (n8n || "–") : "")
    : host.os;
  rows(
    $("specs"),
    preview.checked
      ? [
          [
            "Dashboard",
            host.native
              ? "Rust binary"
              : host.cargo && host.node
                ? "Build from source"
                : "Unavailable",
            "LayoutDashboard",
            host.native || (host.cargo && host.node) ? "good" : "bad",
          ],
          ["Free on this drive", host.disk + " GB", "HardDrive"],
        ]
      : [
          [
            "Docker",
            host.docker ? "Running" : "Unavailable",
            "Container",
            host.docker ? "good" : "bad",
          ],
          ...(host.cpus
            ? [
                ["Processors", host.cpus + " CPUs", "Cpu"],
                ["Docker memory", host.memoryGiB + " GB", "MemoryStick"],
              ]
            : []),
          ["Free on this drive", host.disk + " GB", "HardDrive"],
        ],
  );
  const low = host.memoryGiB && host.memoryGiB < 12;
  const lowDisk = $("starter").checked && host.disk < 20;
  $("capacity").hidden = !stack || !ai.checked;
  $("capacity").classList.toggle("warning", !!(low || lowDisk));
  $("capacity").textContent =
    low && lowDisk
      ? "Docker has less than 12 GB of RAM and this drive has less than 20 GB free. Increase resources or run Local AI elsewhere."
      : low
        ? "Docker has less than 12 GB of RAM. For the full stack, increase its memory or run Local AI elsewhere."
        : lowDisk
          ? "Less than 20 GB free on this drive. Check Docker’s disk space before downloading starter models."
          : "Allow 12 GB of RAM and 20 GB of Docker storage for the full stack.";
}
function showMethod(next) {
  method = next;
  const agent = method === "agent";
  $("setup").hidden = false;
  $("routes").hidden = host.remote;
  for (const button of $("routes").querySelectorAll("button"))
    button.setAttribute("aria-pressed", String(button.id === method));
  $("refresh").hidden = method !== "local";
  $("choose").hidden = method !== "local";
  $("handoff").hidden = method === "local";
  $("targetRow").hidden = $("profileRow").hidden = !agent;
  $("actionRow").hidden = agent;
  $("heading").textContent = host.remote
    ? host.existing
      ? "Manage Logios on your server"
      : "Set up Logios on your server"
    : method === "local" && host.existing
      ? "Manage Logios"
      : host.existing
        ? "Set up Logios"
        : "Welcome to Logios";
  $("commandTitle").textContent = agent
    ? "Instructions for your agent"
    : host.shell;
  $("copy").querySelector("span").textContent = agent
    ? "Copy instructions"
    : "Copy command";
  if (!$("handoff").hidden) updateSnippet();
  if (!host.remote && method === "remote")
    $("sshHost").focus({ preventScroll: true });
}
function updateSnippet() {
  const agent = method === "agent",
    remote = !agent || $("target").value === "remote",
    connect = !agent && $("action").value === "connect";
  $("sshRow").hidden = !remote;
  const name = $("sshHost")
      .value.trim()
      .replace(/^ssh[ \t]+/, ""),
    instance = $("instance").value.trim();
  const validHost =
    !remote ||
    (name !== "ssh" &&
      /^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(
        name,
      ));
  const validInstance =
    !instance || /^[a-z0-9][a-z0-9_-]{0,40}$/.test(instance);
  const target = name;
  let suffix = instance && validInstance ? " --instance " + instance : "";
  $("customPorts").hidden = connect;
  $("customWizardRow").hidden = agent;
  const fields = connect
    ? []
    : [
        ["customBoard", "port"],
        ["customAutomation", "n8n-port"],
        ...($("customApps").value ? [["customApps", "apps-port"]] : []),
        ...(agent ? [] : [["customWizard", "setup-port"]]),
      ];
  const ports = fields.flatMap(([id]) => {
    const port = Number($(id).value || $(id).placeholder);
    return id === "customApps"
      ? Object.keys(host.appPorts).map((_, i) => port + i)
      : [port];
  });
  const validPorts =
    fields.every(([id]) => $(id).validity.valid) &&
    new Set(ports).size === ports.length;
  if (validPorts)
    for (const [id, flag] of fields) {
      if ($(id).value) suffix += " --" + flag + " " + $(id).valueAsNumber;
    }
  $("customSummary").textContent =
    !validInstance || !validPorts
      ? "Check advanced settings"
      : [instance, ...fields.map(([id]) => $(id).value)]
          .filter(Boolean)
          .join(" · ");
  $("methodHint").textContent = agent
    ? "Leave choices on Ask me first to decide with your agent."
    : connect
      ? "The server must already be running. Closing this tunnel leaves your services online."
      : "The server needs Python 3.9+, Docker and Compose. Use an SSH key or agent to forward optional app ports automatically.";
  $("instruction").textContent = agent
    ? "Paste into a coding agent with terminal access to this folder. You’ll approve the plan before it installs anything."
    : "Run this on your computer and leave the terminal open. " +
      (connect ? "Your dashboard" : "The server setup") +
      " will open in your browser.";
  $("copy").disabled = !validHost || !validInstance || !validPorts;
  $("copyStatus").textContent = !validHost
    ? name
      ? "Check the SSH destination."
      : "Enter an SSH destination."
    : !validInstance
      ? "Use lowercase letters, digits, hyphens or underscores."
      : !validPorts
        ? "Use different ports from 1 to 65535."
        : "";
  const profile = $("profile").value;
  $("agentApps").hidden = !agent;
  const optional = [
    ...document.querySelectorAll("#agentChoices input:checked"),
  ].map((x) => x.value);
  $("agentSelection").textContent = optional
    .map((k) => host.apps[k].name)
    .join(", ");
  $("fullHint").hidden = profile !== "full";
  const custom = profile === "custom";
  $("agentServices").hidden = !agent || !custom;
  const services = custom
    ? [...document.querySelectorAll("#agentServices input[value]:checked")].map(
        (x) => x.value,
      )
    : [];
  $("agentProviderRow").hidden = !services.includes("hermes");
  const share =
    services.includes("hermes") && $("agentProvider").value === sharedPlan;
  planSharingHint("agentPlanSharing", share);
  $("agentStarterRow").hidden = !services.includes("ai");
  const starter =
    profile === "full" ||
    (services.includes("ai") && $("agentStarter").checked);
  const selected = [
    ...(profile === "full" ? ["ai", "voice", "automation"] : services),
    ...optional,
  ];
  const options =
    profile === "ask"
      ? ""
      : " --services " +
        (selected.join(",") || "core") +
        (starter ? " --starter-models" : "");
  if ($("copy").disabled) {
    $("snippet").textContent = "";
    return;
  }
  $("snippet").textContent = agent
    ? [
        "Guide me through Logios setup. Read AGENTS.md beside logios.py. Ask one question at a time, starting with what I want to do.",
        remote
          ? "Use only SSH host " + target + "."
          : $("target").value === "local"
            ? "Use this computer."
            : "Ask where to host it (this computer or an SSH server) before running any commands.",
        "Walk me through each relevant service. Offer to install, connect an existing service or skip it. Ask about AI models and Hermes separately.",
        !options && optional.length
          ? "Include " + optional.join(", ") + " in the plan."
          : "",
        $("target").value === "ask"
          ? "Use " +
            host.launcher +
            " agent plan with the agreed target and services. Include --ssh HOST on every remote operation." +
            (suffix || options ? " Requested flags:" + suffix + options : "")
          : "Plan with " +
            host.launcher +
            " agent plan" +
            (remote ? " --ssh " + target : "") +
            suffix +
            options +
            (options ? "" : " and the agreed service flags."),
        services.includes("hermes")
          ? "Use Hermes with " +
            $("agentProvider").selectedOptions[0].textContent +
            ". Leave authentication to me. Show me how to run logios.py hermes --provider " +
            (share ? "nous" : $("agentProvider").value) +
            " privately on the selected host and instance."
          : "",
        share
          ? "I will enable Plan sharing privately at " +
            nousSettings +
            " and verify model coverage. Do not select paid alternatives."
          : "",
        "Check resources. Explain downloads and costs. Wait for my approval before making changes. Guide me through private sign-ins, never ask for secrets in chat. Verify each feature with me and list what still needs setup.",
      ]
        .filter(Boolean)
        .join("\n")
    : host.launcher +
      (connect ? " connect --ssh " : " remote ") +
      target +
      suffix;
}
for (const id of ["local", "remote", "agent"])
  $(id).onclick = () => {
    if (!busy && !host.remote) showMethod(id);
  };
$("destination").oninput = updateSnippet;
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("snippet").textContent);
    $("copyStatus").textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents($("snippet"));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    $("copyStatus").textContent = "Selected. Use Copy.";
  }
};
async function inspect() {
  $("refresh").disabled =
    $("install").disabled =
    $("stop").disabled =
    busy =
      true;
  try {
    const previous = host;
    host = await api("checks");
    providerChoices(host.hermesProviders);
    appChoices();
    $("host").textContent = host.os;

    $("tunnel").hidden = !host.remote;
    const local = host.os.startsWith("macOS") ? "This Mac" : "This device";
    $("localName").textContent = local;
    $("machineTitle").textContent = host.remote ? "SSH server" : local;
    if (host.remoteDocker || (host.docker && !host.localDocker)) {
      host.docker = "";
      $("docker").textContent =
        "Docker points to a different machine. Select a local context or use SSH.";
    } else
      $("docker").textContent = host.docker
        ? host.existing
          ? "Use your existing Docker installation"
          : "Choose tools to install with Docker."
        : "Start Docker with Compose to use this option";
    const canPreview = host.native || (host.cargo && host.node);
    $("node").textContent = host.native
      ? "Connect tools you already use. No Docker needed."
      : canPreview
        ? "Build from source and connect your existing services."
        : "Use the standalone ZIP or install Rust, Node.js 24+ and npm to build";
    rows($("versions"), [
      ["Docker", host.docker || "Unavailable"],
      ["Compose", host.compose || "Unavailable"],
      ["Node.js", host.node || "Unavailable"],
      ["Rust / Cargo", host.cargo ? "Installed" : "Unavailable"],
    ]);
    $("runtimeLinks").hidden = !!host.docker && !!canPreview;
    const preserve =
      previous &&
      previous.existing === host.existing &&
      previous.selected.join() === host.selected.join();
    if (!preserve || host.existing) {
      $("boardPort").value = host.port;
      $("automationPort").value = host.automation;
      $("appsPort").value = host.appPorts.gitea;
    }
    docker.disabled = !host.docker;
    preview.disabled = !canPreview;
    if (
      !preserve ||
      !((docker.checked && host.docker) || (preview.checked && canPreview))
    ) {
      docker.checked = !!host.docker && (host.existing || !canPreview);
      preview.checked = !docker.checked && !!canPreview;
    }
    if (!preserve) {
      $("starter").checked = false;
      for (const x of choices)
        x.checked = host.existing
          ? host.selected.includes(x.value)
          : x.defaultChecked;
    }
    if (!host.docker && !canPreview) $("advanced").open = true;

    $("check").hidden = $("progress").hidden = $("failure").hidden = true;
    $("stop").disabled = busy = false;
    document.body.classList.toggle("welcome", !host.remote && !host.existing);
    showMethod(host.remote ? "local" : method);
    select();
    if (
      !previous &&
      document.body.classList.contains("welcome") &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const stop = () => document.body.classList.remove("introducing");
      document.body.classList.add("introducing");
      document.addEventListener("keydown", stop, { once: true });
      document.addEventListener("pointerdown", stop, { once: true });
      $("setup").addEventListener("animationend", stop, { once: true });
    }
  } finally {
    $("refresh").disabled = false;
  }
}
async function progress() {
  const s = await api("status");
  if (s.stage === "choose") return inspect();
  document.body.classList.remove("welcome", "introducing");
  $("refresh").hidden = true;
  $("check").hidden =
    $("setup").hidden =
    $("handoff").hidden =
    $("choose").hidden =
    $("failure").hidden =
      true;
  const first = $("progress").hidden;
  $("progress").hidden = false;
  const ready = s.stage === "ready",
    error = s.stage === "failed",
    stopped = s.stage === "stopped";
  const title = stopped
    ? "Logios is stopped"
    : ready
      ? "Dashboard running"
      : error
        ? "Setup paused"
        : s.stage === "stopping"
          ? "Stopping Logios"
          : "Setting up Logios";
  if ($("title").textContent !== title) $("title").textContent = title;
  if (first) {
    window.scrollTo(0, 0);
    $("title").focus({ preventScroll: true });
  }
  $("status").textContent = stopped
    ? "Your volumes are preserved."
    : ready
      ? [
          s.warning,
          s.mode === "preview"
            ? "Keep this terminal open."
            : s.remote
              ? "Keep the SSH tunnel open."
              : "",
          s.mode === "preview"
            ? "Only the dashboard started. Connect your existing services in Settings."
            : "Continue to Settings to configure and test your services.",
        ]
          .filter(Boolean)
          .join(" ")
      : error
        ? s.error
        : "Keep your terminal open. Large downloads can take several minutes.";
  $("address").textContent = ready ? s.address : "";
  $("log").open = !ready;
  $("log").querySelector("summary").hidden = !ready;
  $("steps").replaceChildren(
    ...s.steps.map((name, i) => {
      const row = document.createElement("div"),
        text = document.createElement("span");
      const state =
        i === s.steps.length - 1 && ready && s.warning
          ? "failed"
          : i < s.steps.length - 1 || ready || stopped
            ? "done"
            : error
              ? "failed"
              : "running";
      row.className = "step " + state;
      text.textContent = name;
      row.append(
        icon(
          { running: "LoaderCircle", done: "Check", failed: "CircleAlert" }[
            state
          ],
        ),
        text,
      );
      if (state === "running" && s.since) {
        const time = document.createElement("time");
        time.textContent =
          Math.max(0, Math.floor((Date.now() - s.since) / 1000)) + "s";
        row.append(time);
      }
      return row;
    }),
  );
  firstRun(ready ? s.apps : null, ready ? s.backup : null);
  const health =
    s.health?.filter(
      (x) => !x.startsWith("Installed ") || x.endsWith(" down"),
    ) ?? [];
  $("health").hidden = !ready || !health.length;
  if (!$("health").hidden) {
    const dl = document.createElement("dl");
    const heading = document.createElement("h2");
    heading.textContent = "Service checks";
    const setup = s.setup || {};
    const chat = {
      off: "Off",
      unselected: "Choose a model",
      unavailable: "Model unavailable",
      untested: "Test a reply",
      tested: "Last test passed",
    }[setup.chat];
    const showChat =
      chat &&
      (setup.chat !== "unselected" ||
        health.some((x) => /^(Hermes|Ollama|OpenAI-compatible) /.test(x)));
    rows(dl, [
      ...(showChat ? [["Chat", chat]] : []),
      ...health.map((item) => {
        const ok = item.endsWith(" up");
        if (item === "Hermes up" && setup.missingHermesStarter)
          return ["Hermes", "Default model missing"];
        if (item === "Ollama up" && setup.emptyOllama)
          return ["Ollama", "No models installed"];
        if (item === "n8n up" && setup.missingN8nKey)
          return ["n8n", "Add API key for workflows"];
        if (item === "Dictation up")
          return ["Dictation", "Try a recording in Ask"];
        return [
          item.replace(/ (up|down|partial)$/, ""),
          ok ? "Reachable" : item.endsWith(" partial") ? "Partial" : "Offline",
          null,
          ok ? "" : "bad",
        ];
      }),
    ]);
    $("health").replaceChildren(heading, dl);
  }
  $("hermesSetup").hidden = !(ready && s.hermesLauncher);
  if (ready && s.hermesLauncher) {
    $("hermesHint").textContent = s.remote
      ? "Run this in a second SSH session on this server."
      : "Run this in a private terminal on this machine.";
    planSharingHint("installedPlanSharing", s.hermesProvider === sharedPlan);
    $("hermesCommand").textContent = s.hermesLauncher;
  }
  $("open").hidden = !ready;
  $("back").hidden = !error && !stopped;
  if (!ready && !error && !stopped)
    setTimeout(() => progress().catch(fail), 1200);
}
async function submit(path, options) {
  busy = $("install").disabled = $("stop").disabled = true;
  try {
    await api(path, options);
    await progress();
  } catch {
    fail();
  }
}
$("stop").onclick = () => {
  if (confirm("Stop Logios and all selected services on this host?"))
    submit("stop");
};
$("install").onclick = () => {
  if (busy) return;
  if (
    docker.checked &&
    changed() &&
    !confirm(
      "Apply this selection and stop unselected services? Stored data will be kept.",
    )
  )
    return;
  const inputs = [
    $("boardPort"),
    ...(automation.checked ? [$("automationPort")] : []),
  ];
  const invalid = [
    ...inputs,
    ...($("appsPortRow").hidden ? [] : [$("appsPort")]),
  ].find((x) => !x.checkValidity());
  if (!$("ports").hidden && invalid) {
    $("advanced").open = true;
    invalid.reportValidity();
    return;
  }
  submit("install", {
    hermesProvider:
      docker.checked && hermes.checked ? $("provider").value : undefined,
    appsStart:
      $("ports").hidden || $("appsPortRow").hidden
        ? undefined
        : $("appsPort").valueAsNumber,
    ports: $("ports").hidden
      ? undefined
      : [
          $("boardPort").valueAsNumber,
          automation.checked
            ? $("automationPort").valueAsNumber
            : host.automation,
        ],
    starter: docker.checked && ai.checked && $("starter").checked,
    reports: preview.checked && host.t3 && $("t3").checked,
    mode: docker.checked ? "docker" : "preview",
    choices: docker.checked
      ? choices.filter((x) => x.checked).map((x) => x.value)
      : [],
  });
};
$("open").onclick = async () => {
  $("open").disabled = true;
  try {
    const { url } = await api("open");
    sessionStorage.removeItem("setup");
    location.replace(url);
  } catch {
    fail();
  }
};
$("refresh").onclick = $("back").onclick = () => inspect().catch(fail);
$("retry").onclick = () => progress().catch(fail);
$("choose").oninput = select;
progress().catch(fail);
