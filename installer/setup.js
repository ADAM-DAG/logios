const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem("setup");
history.replaceState(null, "", "/");
if (token) sessionStorage.setItem("setup", token);
const [docker, preview] = document.querySelectorAll("input[name=mode]");
const choices = [...document.querySelectorAll("#options input[value]")];
let host;
async function api(path, body = {}) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: { "X-Setup": token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error();
  return r.json();
}
function fail() {
  $("failure").textContent =
    "Reopen the private link from the setup terminal. If setup has closed, run python3 logios.py again.";
}
function changed() {
  return (
    host.existing &&
    choices.some((x) => x.checked !== host.selected.includes(x.value))
  );
}
function stage(index) {
  document.querySelectorAll("nav span").forEach((el, i) => {
    if (i === index) el.setAttribute("aria-current", "step");
    else el.removeAttribute("aria-current");
    el.classList.toggle("completed", i < index);
  });
}
function select() {
  if (!host) return;
  $("starterRow").hidden = !choices.find((x) => x.value === "ai").checked;
  $("ports").hidden = !docker.checked || host.existing || host.remote;
  $("stop").hidden = !docker.checked || !host.existing;

  $("reports").hidden = !preview.checked || !host.t3;
  $("options").hidden = !docker.checked;
  $("install").disabled = !(docker.checked || preview.checked);
  $("install").textContent = docker.checked
    ? host.existing
      ? changed()
        ? "Apply changes →"
        : "Start Logios →"
      : "Install Logios →"
    : "Start dashboard →";
  $("hint").textContent =
    !docker.checked && !preview.checked
      ? "Install Docker with Compose or Node.js 24+ using the links below, then check again."
      : docker.checked
        ? host.existing
          ? changed()
            ? "Unselected services will stop. Their stored data stays on this host."
            : "Your current selection and data will be preserved."
          : choices.some((x) => x.checked)
            ? "Allow 20 GB on the Docker host and 12 GB of available memory for the full stack."
            : "Runs the dashboard in Docker without additional services."
        : "Keep the terminal open while using the dashboard. Stop with Control-C.";
}
function showMethod(method) {
  const agent = method === "agent";
  for (const button of $("targets").children)
    button.setAttribute("aria-pressed", String(button.id === method));
  $("choose").hidden = method !== "local";
  $("handoff").hidden = method === "local";
  $("targetRow").hidden = $("profileRow").hidden = !agent;
  $("method").textContent = agent ? "Use an AI agent" : "Run on another server";
  $("methodHint").textContent = agent
    ? "Copy a setup request for an agent with terminal access to this folder. You keep control of account sign-ins."
    : "Keep Docker and your data on the server. You’ll need SSH access, Python 3.9+ and Docker Compose there.";
  $("instruction").textContent = agent
    ? "Paste this into your coding agent."
    : "Run this in " +
      host.shell +
      " here. Keep it open for the private tunnel. The server setup will open in your browser.";
  $("copy").textContent = agent ? "Copy request" : "Copy command";
  updateSnippet();
}
function updateSnippet() {
  const agent = !$("targetRow").hidden;
  const remote = !agent || $("target").value === "remote";
  $("sshRow").hidden = !remote;
  const name = $("sshHost").value.trim();
  const valid =
    !remote ||
    /^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name);
  const target = valid ? name : "user@server";
  $("copy").disabled = !valid;
  $("copyStatus").textContent = valid
    ? ""
    : name
      ? "Check the SSH destination."
      : "Enter an SSH destination.";
  $("fullHint").hidden = $("profile").value !== "full";
  const service = {
    ask: "Ask which services I want before applying.",
    core: "Install only the Docker dashboard (--services core).",
    full: "Install the full stack (--services ai,voice,automation --starter-models).",
  }[$("profile").value];
  $("snippet").textContent = agent
    ? [
        "Set up Logios " +
          (remote
            ? "only on SSH host " + target + ". Do not install locally."
            : "on this computer."),
        "Read AGENTS.md beside logios.py first.",
        "Start with " +
          host.launcher +
          " agent plan" +
          (remote ? " --ssh " + target : ""),
        service,
        "Check the plan and resources, apply and verify. Ask before changing an existing installation. Keep credentials private. Give me the connect command.",
      ].join("\n")
    : host.launcher + " remote " + target;
}
for (const button of $("targets").children)
  button.onclick = () => showMethod(button.id);
for (const id of ["target", "profile", "sshHost"])
  $(id).oninput = updateSnippet;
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
  $("failure").textContent = "";
  $("refresh").disabled = true;
  try {
    host = await api("checks");
    stage(0);
    $("host").textContent = host.os;
    $("targets").hidden = host.remote;
    if (host.os.startsWith("macOS")) $("local").textContent = "This Mac";
    if (host.remote) {
      $("intro").textContent =
        "Connected over SSH. Services and data stay on this server. Keep the tunnel open.";
    }
    $("boardPort").value = host.port;
    $("automationPort").value = host.automation;
    $("engine").textContent = host.docker ? "v" + host.docker : "Offline";
    $("docker").textContent = host.docker
      ? host.existing
        ? "Resume your existing installation"
        : "Docker Compose · runs in the background"
      : "Start Docker with Compose, then check again.";
    $("node").textContent = host.node ? "Node " + host.node : "Node 24+ needed";
    $("n8n").textContent = ":" + host.automation;
    $("details").textContent = [
      "System      " + host.os,
      "Free disk   " + host.disk + " GB on this volume",
      ...(host.resources ? ["Docker      " + host.resources] : []),
      "Compose     " + (host.compose || "Unavailable"),
      "Dashboard   127.0.0.1:" + host.port,
    ].join("\n");
    docker.disabled = !host.docker;
    preview.disabled = !host.node;
    docker.checked = !!host.docker;
    preview.checked = !host.docker && !!host.node;
    $("starter").checked = !host.existing || !host.selected.includes("ai");
    for (const x of choices) {
      x.disabled = false;
      if (host.existing) x.checked = host.selected.includes(x.value);
    }
    if (!host.docker && !host.node)
      document.querySelector("details").open = true;
    $("check").hidden = true;
    $("choose").hidden = false;
    $("progress").hidden = true;
    select();
  } catch {
    fail();
  } finally {
    $("refresh").disabled = false;
  }
}
async function progress() {
  const s = await api("status");
  if (s.stage === "choose") return inspect();
  $("check").hidden = true;
  $("targets").hidden = $("handoff").hidden = $("choose").hidden = true;
  $("progress").hidden = false;
  const ready = s.stage === "ready",
    error = s.stage === "failed",
    stopped = s.stage === "stopped";
  stage(ready ? 2 : 1);
  $("address").hidden = !ready || !s.address;
  $("address").textContent = s.address || "";
  $("health").replaceChildren(
    ...(s.health || []).map((status) => {
      const span = document.createElement("span");
      span.textContent = status;
      span.className = status.endsWith(" up") ? "good" : "bad";
      return span;
    }),
  );
  $("title").textContent = stopped
    ? "Logios is stopped"
    : ready
      ? "Logios is ready"
      : error
        ? "Setup paused"
        : "Setting up Logios";
  $("status").textContent = stopped
    ? "All selected services have stopped. Your volumes are preserved."
    : ready
      ? s.warning ||
        (s.mode === "preview"
          ? "Keep the terminal open while you use Logios."
          : "Your services are running. Connect accounts in the dashboard.")
      : error
        ? s.error
        : "Keep your terminal open. Large downloads can take several minutes.";
  $("steps").replaceChildren(
    ...s.steps.map((name, i) => {
      const el = document.createElement("div");
      el.className =
        "step " +
        (i === s.steps.length - 1 && !ready && !stopped
          ? error
            ? "failed"
            : "running"
          : "");
      el.textContent = name;
      if (el.classList.contains("running") && s.since) {
        const code = document.createElement("code");
        code.textContent =
          Math.max(0, Math.floor((Date.now() - s.since) / 1000)) + "s";
        el.append(code);
      }
      return el;
    }),
  );
  $("log").textContent =
    s.steps
      .map((v, i) => String(i + 1).padStart(2, "0") + "  " + v)
      .join("\n") + "\nDetailed output is in your terminal.";
  $("open").hidden = !ready;
  $("back").hidden = !error && !stopped;
  if (!ready && !error && !stopped)
    setTimeout(() => progress().catch(fail), 1200);
}
$("stop").onclick = async () => {
  if (!confirm("Stop Logios and all selected services on this host?")) return;
  try {
    await api("stop");
    await progress();
  } catch {
    fail();
  }
};
$("install").onclick = async () => {
  if (
    docker.checked &&
    changed() &&
    !confirm(
      "Apply this selection and stop unselected services? Stored data will be kept.",
    )
  )
    return;
  const inputs = [$("boardPort"), $("automationPort")];
  if (!$("ports").hidden && inputs.some((x) => !x.checkValidity())) {
    $("ports").closest("details").open = true;
    inputs.find((x) => !x.checkValidity()).reportValidity();
    return;
  }
  $("install").disabled = true;
  try {
    await api("install", {
      ports: $("ports").hidden ? undefined : inputs.map((x) => x.valueAsNumber),
      starter: $("starter").checked,
      reports: preview.checked && $("t3").checked,
      mode: docker.checked ? "docker" : "preview",
      choices: choices.filter((x) => x.checked).map((x) => x.value),
    });
    await progress();
  } catch {
    fail();
  }
};
$("open").onclick = async () => {
  try {
    const { url } = await api("open");
    sessionStorage.removeItem("setup");
    location.replace(url);
  } catch {
    fail();
  }
};
$("refresh").onclick = $("back").onclick = inspect;
document.addEventListener("change", select);
progress().catch(fail);

$("automationPort").oninput = () => {
  $("n8n").textContent = ":" + $("automationPort").value;
};
