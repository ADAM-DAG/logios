"""Add CPU dictation to the running private dashboard without reconfiguring peers."""

import json
import os
from pathlib import Path
import subprocess
import tempfile

import installer
from .apps import app_ports, port_env
from .backup import project_lock


def output(*args, cwd=None, env=None, timeout=30):
    return subprocess.check_output(
        args, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, text=True, timeout=timeout,
    ).strip()


def save(path, text):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as temp:
        temp.write(text)
        temp.flush()
        os.fsync(temp.fileno())
    Path(temp.name).replace(path)


def add_dictation(plan):
    if not plan["installed"] or not (plan["plan_session"] or plan["dashboard_update"]):
        return dict(ok=False, state="unavailable")
    stage = "unavailable"
    try:
        with project_lock(installer.CONFIG):
            path = installer.SETTINGS
            original = path.read_text()
            config = installer.settings()
            profiles = config.get("COMPOSE_PROFILES", "")
            project = plan["project"]
            if (config.get("LOGIOS_ORIGIN") or len(config.get("LOGIOS_SPEECH_KEY", "")) < 32
                    or config.get("LOGIOS_PROJECT", "logios") != project
                    or original.count("COMPOSE_PROFILES=") != 1):
                return dict(ok=False, state=stage)
            board = project + "-board-1"
            label = 'com.docker.compose.project.working_dir'
            root = Path(output("docker", "inspect", "-f",
                               '{{index .Config.Labels "' + label + '"}}', board)).resolve()
            if (root.parent != (Path.home() / ".local/share/logios/releases").resolve()
                    or not (root / "compose.yaml").is_file()):
                return dict(ok=False, state=stage)
            base = ["docker", "compose", "-p", project, "--env-file", str(path),
                    "-f", "compose.yaml"]
            if config.get("LOGIOS_DEFAULT_SUBNET"):
                base.extend(["-f", "deploy/networks.compose.yaml"])
            if config.get("LOGIOS_REPORT_DIR"):
                base.extend(["-f", "deploy/t3.compose.yaml"])
            ports = app_ports(int(config.get("LOGIOS_PORT", 8787)), config.get("LOGIOS_APPS_PORT"))
            updated = profiles if "voice" in profiles.split(",") else (profiles + ",voice").lstrip(",")
            env = dict(os.environ, **config)
            env.update(port_env(ports), COMPOSE_PROFILES=updated)

            def compose(*args, timeout=30):
                return output(*base, *args, cwd=root, env=env, timeout=timeout)

            def check_board():
                # Never replace the dashboard with a differently tagged build.
                image = output("docker", "inspect", "-f", "{{.Image}}", board)
                tag = output("docker", "inspect", "-f", "{{.Config.Image}}", board)
                if image != output("docker", "image", "inspect", "-f", "{{.Id}}", tag):
                    raise RuntimeError("Dashboard image changed")

            check_board()
            stage = "download"
            health = ("exec", "-T", "speech", "python", "-c",
                      "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=5)")
            try:
                compose(*health)
            except subprocess.SubprocessError:
                compose("up", "-d", "--no-deps", "--force-recreate", "speech", timeout=1200)
            stage = "model"
            compose("exec", "-T", "speech", "python", "-c",
                    "from gateway import model; model()", timeout=600)
            compose(*health)
            stage = "dashboard"
            check_board()
            if path.read_text() != original:
                return dict(ok=False, state=stage)
            def start_board():
                compose("up", "-d", "--no-deps", "--no-build", "--wait",
                        "--wait-timeout", "65", "board", timeout=100)
                compose("exec", "-T", "board", "logios", "health")

            changed = original.replace("COMPOSE_PROFILES=" + profiles, "COMPOSE_PROFILES=" + updated)
            if updated != profiles:
                save(path, changed)
            try:
                start_board()
                provider = compose("exec", "-T", "board", "logios", "speech-provider")
                if json.loads(provider) != {"url": "http://speech:8000"}:
                    raise RuntimeError("Unexpected provider")
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
                if updated != profiles and path.read_text() == changed:
                    save(path, original)
                    env["COMPOSE_PROFILES"] = profiles
                    start_board()
                raise
            return dict(ok=True, state="ready")
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        return dict(ok=False, state=stage)
