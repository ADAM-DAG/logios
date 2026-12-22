const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem("setup");
history.replaceState(null, "", "/");
if (token) sessionStorage.setItem("setup", token);
const [docker, preview] = document.querySelectorAll("input[name=mode]");
const choices = [...document.querySelectorAll("#options input[type=checkbox]")];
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
function select() {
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
async function inspect() {
  $("failure").textContent = "";
  $("refresh").disabled = true;
  try {
    host = await api("checks");
    $("host").textContent = host.os;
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
      "Compose     " + (host.compose || "Unavailable"),
      "Dashboard   127.0.0.1:" + host.port,
    ].join("\n");
    docker.disabled = !host.docker;
    preview.disabled = !host.node;
    docker.checked = !!host.docker;
    preview.checked = !host.docker && !!host.node;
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
  $("choose").hidden = true;
  $("progress").hidden = false;
  const ready = s.stage === "ready",
    error = s.stage === "failed",
    stopped = s.stage === "stopped";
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
  $("install").disabled = true;
  try {
    await api("install", {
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
