"""A short-lived, loopback-only installer. Docker access stays on the host."""

import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import secrets
import shlex
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser

from .apps import APPS, SERVICES, app_ports, conflicting_ai, port_issues

ROOT = Path(__file__).resolve().parents[1]
CONFIG = Path(os.environ.get("LOGIOS_CONFIG", Path.home() / ".config/logios")).resolve()
SETTINGS = CONFIG / "stack.env"
TOKEN = secrets.token_urlsafe(32)
LOCK = threading.Lock()
STATUS = dict(stage="choose", steps=[], error="")
CHILD = None
PORT = int(os.environ.get("LOGIOS_SETUP_PORT", "8786"))
ORIGIN = f"http://127.0.0.1:{PORT}"
PREVIEW = dict(
    os.environ,
    HOST="127.0.0.1",
    LOGIOS_HOME=os.environ.get(
        "LOGIOS_HOME", str(Path.home() / ".local/share/logios-preview")
    ),
)

# Keep raw Compose output in the terminal. Only the exit code crosses into setup.
NO_NETWORK_RANGE = 75
NETWORK_HINT = (
    "Docker has no free network address ranges. Ask the Docker host owner to "
    "review existing networks and address pools, then retry with the same project. "
    "Changing dashboard ports will not help."
)


def compose_up(command, env):
    exhausted = False
    with subprocess.Popen(command, cwd=ROOT, env=env, stderr=subprocess.PIPE) as proc:
        for line in proc.stderr:
            sys.stderr.buffer.write(line)
            sys.stderr.buffer.flush()
            if b"all predefined address pools have been fully subnetted" in line.lower():
                exhausted = True
        code = proc.wait()
    if code and exhausted:
        print(NETWORK_HINT, file=sys.stderr)
        code = NO_NETWORK_RANGE
    if code:
        raise subprocess.CalledProcessError(code, command)


def probe(*cmd):
    try:
        return subprocess.check_output(
            cmd, cwd=ROOT, timeout=8, stderr=subprocess.DEVNULL, text=True
        ).strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def settings():
    if not SETTINGS.exists():
        return {}
    return dict(
        line.split("=", 1)
        for line in SETTINGS.read_text().splitlines()
        if "=" in line and not line.startswith("#")
    )


def available(port):
    with socket.socket() as sock:
        try:
            # Recently stopped Docker listeners can leave connections in TIME_WAIT.
            if os.name == "posix":
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("127.0.0.1", port))
            sock.listen(1)
            return True
        except OSError:
            return False


def port(name, default):
    return int(settings().get(name, os.environ.get(name, default)))


def native_binary():
    configured = os.environ.get("LOGIOS_RUST_BINARY")
    if configured:
        path = Path(configured)
        if not path.is_absolute() or not path.is_file():
            raise ValueError("Set LOGIOS_RUST_BINARY to the absolute path of the Logios executable.")
        return str(path)
    target = Path(os.environ.get("CARGO_TARGET_DIR", ROOT / "backend/target"))
    return str((ROOT / target / "release/logios").resolve())


def docker_endpoint():
    # Resolve the selected endpoint before querying a daemon. A local setup
    # must not inspect another machine via the user's active Docker context.
    endpoint = "" if os.getenv("DOCKER_CONTEXT") else os.getenv("DOCKER_HOST", "")
    return endpoint or probe(
        "docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"
    )


def checks():
    from .hermes import GROUPS as providers

    endpoint = docker_endpoint()
    local = endpoint.startswith(("unix://", "npipe://"))
    docker = probe("docker", "info", "--format", "{{.ServerVersion}}") if local else ""
    compose = probe("docker", "compose", "version", "--short") if local else ""
    node = probe("node", "-p", "process.versions.node")
    resources = (
        probe("docker", "info", "--format", "{{.NCPU}} {{.MemTotal}}").split()
        if docker
        else []
    )
    measured = len(resources) == 2 and all(value.isdigit() for value in resources)
    return dict(
        localDocker=local,
        remoteDocker=bool(endpoint) and not local,
        cpus=int(resources[0]) if measured else None,
        memoryGiB=round(int(resources[1]) / 2**30, 1) if measured else None,
        resources=(
            f"{resources[0]} CPUs · {int(resources[1]) / 2**30:.1f} GB RAM"
            if measured
            else ""
        ),
        remote=bool(os.getenv("SSH_CONNECTION")),
        launcher=(
            "& '"
            + str(sys.executable).replace("'", "''")
            + "' '"
            + str(ROOT / "logios.py").replace("'", "''")
            + "'"
            if sys.platform == "win32"
            else "python3 " + shlex.quote(str(ROOT / "logios.py"))
        ),
        shell="PowerShell" if sys.platform == "win32" else "Terminal",
        os=("macOS" if sys.platform == "darwin" else platform.system())
        + " · "
        + platform.machine(),
        docker=docker if compose else "",
        compose=compose,
        node=(
            node
            if node and int(node.split(".")[0]) >= 24 and shutil.which("npm")
            else ""
        ),
        native=bool(os.environ.get("LOGIOS_RUST_BINARY")),
        cargo=bool(shutil.which("cargo")),
        t3=(Path.home() / ".t3/userdata").is_dir(),
        disk=shutil.disk_usage(ROOT).free // 2**30,
        existing=SETTINGS.exists(),
        apps=APPS,
        hermesProviders=providers,
        appPorts=app_ports(
            port("LOGIOS_PORT", 8787),
            settings().get("LOGIOS_APPS_PORT", os.getenv("LOGIOS_APPS_PORT")),
        ),
        selected=settings().get("COMPOSE_PROFILES", "").split(","),
        port=port("LOGIOS_PORT", 8787),
        automation=port("LOGIOS_N8N_PORT", 5679),
    )


def step(title):
    STATUS["since"] = int(time.time() * 1000)
    STATUS["steps"] = [*STATUS["steps"], title]


def build_preview(node):
    """Reuse the local dashboard only when both inputs and built files match."""
    modules = ROOT / "node_modules"
    stamp = modules / ".logios-preview"

    def digest(paths):
        result = hashlib.sha256()
        for path in sorted(paths):
            if path.is_file() and not path.is_symlink():
                result.update(str(path.relative_to(ROOT)).encode())
                result.update(hashlib.sha256(path.read_bytes()).digest())
        return result.hexdigest()

    def signature():
        inputs = (
            "package.json", "package-lock.json", "node_modules/.package-lock.json",
            "vite.config.ts", "tsconfig.json", "index.html", "NOTICE", "LICENSE",
            "THIRD_PARTY_NOTICES.md", "installer/providers.json",
        )
        parts = [node, platform.system(), platform.machine()]
        parts.append(digest(ROOT / name for name in inputs))
        for folder in ("src", "public", "dist"):
            parts.append(digest((ROOT / folder).rglob("*")))
        return "\n".join(parts).encode()

    if (
        stamp.is_file()
        and (ROOT / "dist/index.html").is_file()
        and (modules / "hono/package.json").is_file()
        and not any(ROOT.glob(".env*"))
        and stamp.read_bytes() == signature()
    ):
        step("Using the existing dashboard build")
        return
    step("Installing dashboard dependencies")
    npm = shutil.which("npm")
    command = ["install", "--no-save"] if modules.exists() else ["ci"]
    run(npm, *command, "--prefer-offline", "--no-fund", "--no-audit", "--ignore-scripts")
    step("Building the dashboard")
    run(npm, "run", "build")
    stamp.write_bytes(signature())


def run(*cmd, env=None, capture=False, timeout=3600):
    result = subprocess.run(
        cmd,
        cwd=ROOT,
        env=env,
        timeout=timeout,
        check=True,
        stdout=subprocess.PIPE if capture else None,
        text=True,
    )
    return result.stdout.strip() if capture else None


def cli(*args, capture=False, env=None):
    return run(
        sys.executable,
        "logios.py",
        *args,
        capture=capture,
        env=env,
        timeout=None if args[0] == "backup" else 3600,
    )


def health(output):
    import re

    # Project only known status labels. Never forward process logs to the browser.
    labels = (
        "Hermes",
        "Ollama",
        "OpenAI-compatible",
        "Dictation",
        "n8n",
        "Mail",
        "GitHub",
        "Home Assistant",
        "Vikunja",
        "Enkrio",
        "Uptime Kuma",
        "Restic",
        "Gitea",
        "Proxmox VE",
    )
    labels = (*labels, *("Installed " + app["name"] for app in APPS.values()))
    return [
        line
        for line in output.splitlines()
        if line
        in {
            f"{label} {state}"
            for label in labels
            for state in ("up", "down", "partial")
        }
        or re.fullmatch(r"custom-[a-z0-9][a-z0-9-]{0,47} (up|down|partial)", line)
    ]


def setup_state(output):
    """Allow only known setup states from the server through to clients."""
    lines = output.splitlines()
    return {
        "chat": next(
            (
                state
                for state in ("off", "unselected", "unavailable", "untested", "tested")
                if "Chat " + state in lines
            ),
            "unknown",
        ),
        "missingHermesStarter": "Hermes starter absent" in lines,
        "emptyOllama": "Ollama empty" in lines,
        "missingN8nKey": "n8n key absent" in lines,
    }


def stop():
    try:
        if not checks()["localDocker"]:
            raise ValueError("Check Docker on the current machine.")
        step("Stopping containers and preserving volumes")
        cli("stop")
        STATUS.update(stage="stopped")
    except Exception:
        STATUS.update(
            stage="failed",
            error="Could not stop the stack. Check Docker in your terminal.",
        )


def install(mode, choices, reports, ports, starter=True, apps_start=None, provider="all"):
    global CHILD
    try:
        step("Checking your host")
        host = checks()
        board = host["port"]
        if mode == "docker" and not host["existing"] and not host["remote"] and ports:
            board = ports[0]
            host["automation"] = ports[1]
        if mode == "docker" and board == host["automation"]:
            if "automation" in choices:
                raise ValueError(
                    "Choose different ports for the dashboard and n8n in System details."
                )
            if not host["existing"] and not host["remote"]:
                host["automation"] = 5680 if board == 5679 else 5679
        if mode == "preview":
            if not host.get("native") and not host["node"]:
                raise ValueError("Install Node.js 24+ and npm, then check again.")
            if not available(board):
                if host["remote"]:
                    raise ValueError(
                        "The forwarded dashboard port is busy. Stop the other dashboard or reconnect with a free port."
                    )
                board = next((p for p in range(8790, 8820) if available(p)), None)
                if board is None:
                    raise ValueError(
                        "No free dashboard port. Set LOGIOS_PORT and reopen setup."
                    )
            if reports and host["t3"]:
                PREVIEW["LOGIOS_T3_DIR"] = str(Path.home() / ".t3")
            elif "LOGIOS_T3_DIR" not in os.environ:
                PREVIEW.pop("LOGIOS_T3_DIR", None)
            PREVIEW["PORT"] = str(board)
            if not host.get("native"):
                if not host.get("cargo"):
                    raise ValueError("Use the standalone ZIP or install Rust and Cargo to build from source.")
                build_preview(host["node"])
                step("Building the Rust backend")
                run("cargo", "build", "--release", "--locked", "--manifest-path", "backend/Cargo.toml")
            step("Starting the local server")
            CHILD = subprocess.Popen(
                [native_binary(), "serve"], cwd=ROOT, env=PREVIEW
            )
            for _ in range(100):
                if CHILD.poll() is not None:
                    raise ValueError(
                        "The dashboard stopped. Check the terminal, then retry."
                    )
                try:
                    with urllib.request.urlopen(
                        f"http://127.0.0.1:{board}/api/health", timeout=1
                    ) as res:
                        if json.load(res).get("ok"):
                            break
                except OSError:
                    time.sleep(0.2)
            else:
                raise ValueError("The dashboard did not start. Check the terminal.")
        else:
            if not host["docker"]:
                raise ValueError(
                    "Start Docker with the Compose plugin, then check again."
                )
            if not host["localDocker"]:
                raise ValueError(
                    "Docker is pointing at another machine. Use the SSH server option or select a local Docker context."
                )
            binding = host["appPorts"]
            if not host["existing"] and not host["remote"] and apps_start is not None:
                binding = app_ports(board, apps_start)
            issues = port_issues(
                {"dashboard": board, "automation": host["automation"], **binding},
                choices,
                host["selected"],
                host["existing"],
                available,
                PORT,
            )
            if issues:
                raise ValueError(issues[0] + " Review System details before retrying.")
            if any(k in APPS for k in choices):
                step("Getting selected apps from their publishers")
            step("Building Logios and starting containers")
            if host["existing"]:
                if set(choices) == set(filter(None, host["selected"])):
                    cli("start")
                else:
                    cli(
                        "configure",
                        "--services",
                        ",".join(choices) or "core",
                        "--defer-model",
                    )
            else:
                cli(
                    "install",
                    "--services",
                    ",".join(choices) or "core",
                    "--defer-model",
                    env=dict(
                        os.environ,
                        LOGIOS_PORT=str(board),
                        LOGIOS_APPS_PORT=str(binding["gitea"]),
                        LOGIOS_N8N_PORT=str(host["automation"]),
                    ),
                )
            if "ai" in choices and starter:
                for kind, title in (
                    ("chat", "Preparing Qwen3 for chat"),
                    ("vision", "Preparing Qwen3-VL for images"),
                ):
                    step(title)
                    cli("model", "--defer-model", "--model", kind)
            step("Waiting for service health checks")
            deadline = time.monotonic() + 180
            while time.monotonic() < deadline:
                try:
                    result = cli("check", "--managed-only", capture=True)
                    STATUS.update(health=health(result), setup=setup_state(result))
                    break
                except subprocess.CalledProcessError as e:
                    STATUS.update(
                        health=health(e.stdout or ""), setup=setup_state(e.stdout or "")
                    )
                    time.sleep(4)
            else:
                try:
                    with urllib.request.urlopen(
                        f"http://127.0.0.1:{board}/api/health", timeout=3
                    ) as res:
                        if not json.load(res).get("ok"):
                            raise ValueError("Check Docker and retry.")
                except OSError:
                    raise ValueError(
                        "Dashboard unreachable. Check Docker and your port settings, then retry."
                    )
                STATUS["warning"] = (
                    "Some services are still offline. Inspect them under Services."
                )
        STATUS["apps"] = (
            {
                k: {**APPS[k], "port": binding.get(k)}
                for k in choices
                if k in APPS
                and "Installed " + APPS[k]["name"] + " up" in STATUS.get("health", [])
            }
            if mode == "docker"
            else {}
        )
        forward = [name for name, app in STATUS["apps"].items() if app["port"]]
        if os.getenv("LOGIOS_WIZARD_TUNNEL") == "1" and forward:
            import select

            print("LOGIOS_APPS " + ",".join(forward), flush=True)
            if (
                not select.select([sys.stdin], [], [], 25)[0]
                or sys.stdin.readline().strip() != "ready"
            ):
                STATUS["warning"] = (
                    "Apps installed. Reopen with connect --ssh to forward their private ports."
                )
                STATUS["apps"] = {
                    name: app for name, app in STATUS["apps"].items() if not app["port"]
                }
        hermes_launcher = ""
        if mode == "docker" and "hermes" in choices:
            from .hermes import PROVIDERS

            login = "nous" if provider == "nous-chatgpt" else provider
            if login not in PROVIDERS:
                provider = login = "all"
            hermes_launcher = host["launcher"] + " hermes --provider " + login
            instance = os.getenv("LOGIOS_WIZARD_INSTANCE")
            if instance:
                hermes_launcher += " --instance " + shlex.quote(instance)
        STATUS.update(
            stage="ready",
            hermesLauncher=hermes_launcher,
            hermesProvider=provider if hermes_launcher else "",
            mode=mode,
            remote=host["remote"],
            board=board,
            address=(
                f"127.0.0.1:{board}"
                if mode == "preview" or not settings().get("LOGIOS_ORIGIN")
                else "Private HTTPS enabled"
            ),
        )
    except ValueError as exc:
        STATUS.update(stage="failed", error=str(exc))
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        if (
            mode == "docker"
            and isinstance(exc, subprocess.CalledProcessError)
            and exc.returncode == NO_NETWORK_RANGE
        ):
            STATUS.update(stage="failed", error=NETWORK_HINT)
            return
        phase = STATUS["steps"][-1]
        hint = (
            "Check the network and free space on the Docker host. Reopen setup and select Download starter models to retry."
            if "Qwen" in phase
            else (
                "Check your internet connection and npm installation, then retry."
                if mode == "preview"
                else "Check Docker, available disk space and port conflicts. See Terminal for the last error."
            )
        )
        STATUS.update(stage="failed", error=hint)
    except Exception:
        STATUS.update(
            stage="failed",
            error="Setup stopped. Review the terminal output, fix the problem and retry. Existing volumes are preserved.",
        )


def run_backup():
    try:
        result = json.loads(cli("backup", capture=True))
        STATUS["backup"] = {
            "state": "done",
            "latest": result["latest"],
            "volumes": len(result["volumes"]),
            "warning": result.get("warning"),
        }
    except Exception:
        STATUS["backup"] = {"state": "failed"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data, kind="application/json", status=200):
        if kind == "application/json":
            data = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        )
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        files = {
            "/": ("installer/index.html", "text/html; charset=utf-8"),
            "/setup.js": ("installer/setup.js", "text/javascript"),
            "/theme.css": ("installer/theme.css", "text/css"),
            "/icons.svg": ("installer/icons.svg", "image/svg+xml"),
            "/style.css": ("installer/style.css", "text/css"),
            "/icon.svg": ("public/icon.svg", "image/svg+xml"),
        }
        if self.path not in files or self.headers.get("Host") != ORIGIN[7:]:
            return self.send({}, status=404)
        path, kind = files[self.path]
        self.send((ROOT / path).read_bytes(), kind)

    def do_POST(self):
        if (
            self.headers.get("Host") != ORIGIN[7:]
            or self.headers.get("Origin") != ORIGIN
            or not hmac.compare_digest(
                self.headers.get("X-Setup", "").encode(), TOKEN.encode()
            )
        ):
            return self.send({}, status=403)
        if self.path == "/checks":
            return self.send(checks())
        if self.path == "/status":
            return self.send(STATUS.copy())
        with LOCK:
            if (
                self.path == "/backup"
                and STATUS["stage"] == "ready"
                and "restic" in STATUS.get("apps", {})
            ):
                current = STATUS.get("backup") or {}
                if current.get("state") == "running":
                    return self.send({"ok": True, "state": "running"})
                STATUS["backup"] = {"state": "running"}
                threading.Thread(target=run_backup, daemon=True).start()
                return self.send({"ok": True, "state": "running"})
            if (
                self.path == "/open"
                and STATUS["stage"] == "ready"
                and (STATUS.get("backup") or {}).get("state") != "running"
            ):
                try:
                    ticket = (
                        run(
                            native_binary(),
                            "ticket",
                            env=PREVIEW,
                            capture=True,
                        )
                        if STATUS["mode"] == "preview"
                        else cli("ticket", capture=True)
                    )
                    if len(ticket) != 64:
                        raise ValueError()
                except Exception:
                    return self.send({}, status=503)
                origin = (
                    settings().get("LOGIOS_ORIGIN", os.environ.get("LOGIOS_ORIGIN"))
                    if STATUS["mode"] == "docker"
                    else None
                )
                if origin:
                    # Never forward a local sign-in ticket to a configurable origin.
                    if not origin.startswith("https://"):
                        return self.send({}, status=400)
                    self.send(dict(url=origin.rstrip("/") + "/#services"))
                    STATUS["stage"] = "opened"
                    return
                self.send(
                    dict(
                        url=f"http://127.0.0.1:{STATUS['board']}/#ticket="
                        + ticket
                        + "&setup"
                    )
                )
                STATUS["stage"] = "opened"
                return
            if (
                self.path == "/stop"
                and SETTINGS.exists()
                and STATUS["stage"] in ("choose", "failed", "stopped")
            ):
                STATUS.update(
                    stage="stopping",
                    steps=[],
                    error="",
                    health=[],
                    warning="",
                    setup={},
                    backup=None,
                )
                threading.Thread(target=stop, daemon=True).start()
                return self.send({"ok": True})
            if self.path != "/install" or STATUS["stage"] not in (
                "choose",
                "failed",
                "stopped",
            ):
                return self.send({}, status=409)
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length < 1024:
                    raise ValueError()
                data = json.loads(self.rfile.read(length))
                mode, choices = data["mode"], data["choices"]
                ports = data.get("ports")
                if ports is not None and (
                    not isinstance(ports, list)
                    or len(ports) != 2
                    or not all(type(p) is int and 1 <= p <= 65535 for p in ports)
                ):
                    raise ValueError()
                if (
                    mode not in ("docker", "preview")
                    or not isinstance(choices, list)
                    or not set(choices) <= set(SERVICES)
                    or conflicting_ai(choices)
                    or len(choices) != len(set(choices))
                    or (
                        data.get("appsStart") is not None
                        and (
                            type(data["appsStart"]) is not int
                            or not 1024 <= data["appsStart"] <= 65532
                        )
                    )
                ):
                    raise ValueError()
            except (TypeError, KeyError, ValueError):
                return self.send({}, status=400)
            STATUS.update(
                stage="installing",
                steps=[],
                error="",
                health=[],
                warning="",
                setup={},
                backup=None,
            )
            threading.Thread(
                target=install,
                args=(
                    mode,
                    choices,
                    data.get("reports") is True,
                    ports,
                    data.get("starter", True) is True,
                    data.get("appsStart"),
                    data.get("hermesProvider", "all"),
                ),
                daemon=True,
            ).start()
            self.send({"ok": True})


def launch():
    os.umask(0o077)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit(f"Port {PORT} unavailable. Set LOGIOS_SETUP_PORT to a free port.")
    url = ORIGIN + "/#" + TOKEN
    print("Private setup link (do not share):", url, flush=True)
    remote = os.getenv("SSH_CONNECTION") or os.getenv("LOGIOS_NO_BROWSER")
    if remote:
        board = port("LOGIOS_PORT", 8787)
        automation = port("LOGIOS_N8N_PORT", 5679)
        print(
            f"From your computer: ssh -N -L {PORT}:127.0.0.1:{PORT} -L {board}:127.0.0.1:{board} -L {automation}:127.0.0.1:{automation} user@server",
            flush=True,
        )
    else:
        threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
    try:
        server.timeout = 1
        # A dropped SSH session leaves stdin at EOF. Release the wizard port
        # once idle, leaving the project and any active install alone.
        tunnel = os.getenv("LOGIOS_WIZARD_TUNNEL") == "1"
        if tunnel:
            import select

        deadline = time.monotonic() + 1800
        while time.monotonic() < deadline:
            server.handle_request()
            if STATUS["stage"] == "opened":
                break
            if (
                STATUS["stage"] in ("installing", "stopping")
                or (STATUS.get("backup") or {}).get("state") == "running"
                or LOCK.locked()
            ):
                deadline = time.monotonic() + 1800
            elif (
                tunnel
                and not LOCK.locked()
                and (STATUS.get("backup") or {}).get("state") != "running"
                and select.select([sys.stdin], [], [], 0)[0]
            ):
                break
        server.server_close()
        if CHILD:
            CHILD.wait()
    except KeyboardInterrupt:
        if CHILD and CHILD.poll() is None:
            CHILD.terminate()
    finally:
        server.server_close()
