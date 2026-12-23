"""Noninteractive Docker setup. Keep credentials and child output out of JSON."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.request

from . import ROOT, available, checks, health, probe, settings

SERVICES = ("ai", "voice", "automation")
LABELS = {"ai": ("Hermes", "Ollama"), "voice": ("Dictation",), "automation": ("n8n",)}


def run_cli(*args, timeout=3600):
    return subprocess.run(
        [sys.executable, "logios.py", *args],
        cwd=ROOT,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        timeout=timeout,
    )


def inspect_stack(plan):
    result = run_cli("check", "--managed-only", timeout=60)
    states = dict(line.rsplit(" ", 1) for line in health(result.stdout))
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(
            f'http://127.0.0.1:{plan["ports"]["dashboard"]}/api/health', timeout=4
        ) as response:
            board = json.loads(response.read(1024)) == {"ok": True}
    except (OSError, ValueError):
        board = False
    states["Dashboard"] = "up" if board else "down"
    required = [name for s in plan["services"] for name in LABELS[s]]
    ready = (
        board
        and result.returncode == 0
        and all(states.get(k) == "up" for k in required)
    )
    optional = [name for name, state in states.items()
                if name not in required and name != "Dashboard" and state != "up"]
    return dict(
        plan,
        attention=optional,
        ok=ready,
        state="ready" if ready else "unhealthy",
        checks=states,
        next=handoff(plan) if ready else "Check Docker status and configured services.",
    )


def handoff(plan):
    todo = ["Open Logios privately with the connect command."]
    if "automation" in plan["services"]:
        todo.append("Claim the private n8n owner account on first use.")
    if "ai" in plan["services"]:
        todo.append("Check model choices under AI defaults.")
    todo.append("Connect personal accounts in Services.")
    return todo


def selection(value):
    items = [] if value == "core" else value.split(",")
    if not set(items) <= set(SERVICES):
        raise RuntimeError(
            "Choose core or a comma-separated selection of ai,voice,automation."
        )
    return [s for s in SERVICES if s in items]


def plan_install(args):
    h = checks()
    existing = h["existing"]
    previous = selection(",".join(h["selected"]) or "core")
    selected = selection(args.services) if args.services else previous
    issues = []
    config = settings()
    project = config.get("LOGIOS_PROJECT", os.getenv("LOGIOS_PROJECT", "logios"))
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", project):
        raise RuntimeError("Invalid Docker project.")
    if not h["docker"]:
        issues.append(
            "Start Docker with the Compose plugin and check permissions on this host."
        )
    else:
        if not h["localDocker"]:
            issues.append(
                "Use a local Docker socket on the target. For another host use --ssh."
            )
        if not existing:
            for resource in ("ps", "volume"):
                cmd = (
                    ["docker", "ps", "-aq"]
                    if resource == "ps"
                    else ["docker", "volume", "ls", "-q"]
                )
                if probe(
                    *cmd, "--filter", "label=com.docker.compose.project=" + project
                ):
                    issues.append(
                        "Docker project already exists. Restore its config or use another instance."
                    )
                    break
    if existing and previous != selected and not args.reconfigure:
        issues.append("Changing installed services requires --reconfigure.")
    if args.starter_models and "ai" not in selected:
        issues.append("Starter models require ai.")
    ports = {"dashboard": h["port"], "automation": h["automation"]}
    if (
        not all(1 <= n <= 65535 for n in ports.values())
        or len(set(ports.values())) != 2
    ):
        issues.append("Choose two different ports in the range 1 to 65535.")
    else:
        for key, n in ports.items():
            if key == "automation" and key not in selected:
                continue
            if (
                not existing or (key == "automation" and key not in previous)
            ) and not available(n):
                issues.append(f"Port {n} is in use on the target.")
    if existing and (
        (args.port and args.port != h["port"])
        or (args.n8n_port and args.n8n_port != h["automation"])
    ):
        issues.append("Existing ports are fixed by the saved configuration.")
    return dict(
        ok=not issues,
        state="blocked" if issues else "planned",
        platform=h["os"],
        docker=h["docker"],
        compose=h["compose"],
        free_gib=h["disk"],
        resources=h["resources"],
        project=project,
        installed=existing,
        services=selected,
        current=previous,
        ports=ports,
        private_https=bool(config.get("LOGIOS_ORIGIN")),
        starter_models=args.starter_models,
        issues=issues,
        action=(
            "install"
            if not existing
            else "configure" if previous != selected else "start"
        ),
    )


def execute(args):
    plan = plan_install(args)
    if args.action == "plan" or not plan["ok"]:
        return plan
    if args.action in ("status", "stop") and not plan["installed"]:
        return dict(plan, ok=False, state="absent", next="Run plan, then apply.")
    if args.action == "status":
        return inspect_stack(plan)
    if args.action == "stop":
        ok = run_cli("stop").returncode == 0
        return dict(plan, ok=ok, state="stopped" if ok else "failed")
    command = [plan["action"]]
    if plan["action"] != "start":
        command += ["--services", ",".join(plan["services"]) or "core", "--defer-model"]
    if run_cli(*command).returncode:
        return dict(
            plan,
            ok=False,
            state="failed",
            next="Check Docker, available disk and ports, then retry apply.",
        )
    if args.starter_models and run_cli("model", "--defer-model").returncode:
        return dict(
            plan,
            ok=False,
            state="model_failed",
            next="Check Ollama and disk space, then retry apply --starter-models.",
        )
    plan.update(installed=True, current=plan["services"])
    deadline = time.monotonic() + 180
    while True:
        result = inspect_stack(plan)
        if result["ok"] or time.monotonic() >= deadline:
            return result
        time.sleep(4)


def main(argv):
    from .remote import dispatch, validate_host

    parser = argparse.ArgumentParser(prog="python3 logios.py " + argv[0],
        epilog="Manage dashboard connections with python3 logios.py agent services --help." if argv[0] == "agent" else None)
    agent = argv[0] == "agent"
    if agent:
        parser.add_argument("action", choices=("plan", "apply", "status", "stop"))
        parser.add_argument(
            "--services", help="core, or comma-separated ai,voice,automation"
        )
        parser.add_argument(
            "--starter-models", action="store_true", help="Download both Qwen models"
        )
        parser.add_argument(
            "--reconfigure",
            action="store_true",
            help="Allow changing an existing selection",
        )
    if argv[0] == "remote":
        parser.add_argument("ssh", metavar="HOST")
    else:
        parser.add_argument(
            "--ssh", metavar="HOST", help="SSH alias or user@host (including Tailscale)"
        )
    parser.add_argument("--instance", help="Isolated installation name, e.g. test")
    parser.add_argument("--port", type=int, help="Dashboard port for first install")
    parser.add_argument(
        "--n8n-port", type=int, help="Automation port for first install"
    )
    parser.add_argument(
        "--setup-port", type=int, default=18786, help="Remote wizard port"
    )
    args = parser.parse_args(argv[1:])
    try:
        if args.ssh is not None:
            validate_host(args.ssh)
        if args.instance is not None and not re.fullmatch(
            r"[a-z0-9][a-z0-9_-]{0,40}", args.instance
        ):
            raise RuntimeError(
                "Use lowercase letters, digits, hyphens or underscores for the instance."
            )
        if not all(
            n is None or 1 <= n <= 65535
            for n in (args.port, args.n8n_port, args.setup_port)
        ):
            raise RuntimeError("Ports must be between 1 and 65535.")
        if (
            agent
            and args.action in ("status", "stop")
            and (args.services or args.reconfigure or args.starter_models)
        ):
            raise RuntimeError("Use selection flags only with plan and apply.")
        if not args.ssh:
            import installer

            if args.instance:
                name = "logios-" + args.instance
                installer.CONFIG = Path.home() / ".config" / name
                installer.SETTINGS = installer.CONFIG / "stack.env"
                os.environ.update(
                    LOGIOS_CONFIG=str(installer.CONFIG), LOGIOS_PROJECT=name
                )
            for key, value in (
                ("LOGIOS_PORT", args.port),
                ("LOGIOS_N8N_PORT", args.n8n_port),
            ):
                if value is not None:
                    os.environ[key] = str(value)
        if args.ssh or not agent:
            result = dispatch(argv[0], args)
            if not agent:
                return 0
        else:
            result = execute(args)
    except (ValueError, OSError, subprocess.SubprocessError, RuntimeError) as exc:
        # Child exceptions can contain arguments, paths or private installer links.
        message = (
            str(exc)
            if type(exc) is RuntimeError
            else "Check the target, setup options, Docker and file permissions."
        )
        result = dict(ok=False, state="error", issues=[message])
    if agent:
        print(json.dumps(result, separators=(",", ":")))
    else:
        print(result["issues"][0], file=sys.stderr)
    return 0 if result["ok"] else 1
