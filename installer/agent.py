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

from . import NETWORK_HINT, NO_NETWORK_RANGE
from . import ROOT, available, checks, health, probe, settings, setup_state
from .apps import APPS, SERVICES, app_ports, conflicting_ai, port_issues

LABELS = {
    "ai": ("Hermes", "Ollama"),
    "hermes": ("Hermes",),
    "voice": ("Dictation",),
    "automation": ("n8n",),
}


LABELS.update({k: ("Installed " + app["name"],) for k, app in APPS.items()})


def run_cli(*args, timeout=3600, env=None):
    return subprocess.run(
        [sys.executable, "logios.py", *args],
        cwd=ROOT,
        env=env,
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
            f"http://127.0.0.1:{plan['ports']['dashboard']}/api/health", timeout=4
        ) as response:
            board = json.loads(response.read(1024)) == {"ok": True}
    except (OSError, ValueError):
        board = False
    states["Dashboard"] = "up" if board else "down"
    required = [name for s in plan["services"] for name in LABELS[s]]
    running = (
        board
        and result.returncode == 0
        and all(states.get(k) == "up" for k in required)
    )
    optional = [
        name
        for name, state in states.items()
        if name not in required and name != "Dashboard" and state != "up"
    ]
    setup = setup_state(result.stdout)
    return dict(
        plan,
        attention=optional,
        ok=running,
        state="running" if running else "unhealthy",
        checks=states,
        setup=setup,
        next=handoff(plan, setup)
        if running
        else "Check Docker status and configured services.",
    )


def handoff(plan, setup):
    todo = ["Open Logios privately with the connect command."]
    if "automation" in plan["services"] and setup["missingN8nKey"]:
        todo.append(
            "Claim the private n8n owner account on first use. Add an API key to show workflows."
        )
    if "hermes" in plan["services"] and setup["chat"] != "tested":
        todo.append(
            "Owner only: run python3 logios.py hermes on the target, choose a provider "
            "and model, then select Hermes in AI defaults and run Test chat."
        )
    if "ai" in plan["services"] and setup["chat"] not in ("tested", "off"):
        if setup["missingHermesStarter"]:
            todo.append(
                "For the default Hermes profile download its model in AI defaults, or choose another provider."
            )
        todo.append(
            "Choose a model in AI defaults and run Test chat with the owner's permission."
        )
    if "voice" in plan["services"]:
        todo.append("Try a short recording. First use may download the speech model.")
    for k in plan["services"]:
        if k in APPS:
            todo.append(APPS[k]["name"] + ". " + APPS[k]["guide"])
    todo.append("Connect personal accounts in Services.")
    return todo


def selection(value):
    items = [] if value == "core" else value.split(",")
    if conflicting_ai(items):
        raise RuntimeError("Choose hermes or ai, not both.")
    if not set(items) <= set(SERVICES):
        raise RuntimeError(
            "Choose core or a comma-separated selection of " + ",".join(SERVICES) + "."
        )
    return [s for s in SERVICES if s in items]


def plan_install(args):
    h = checks()
    existing = h["existing"]
    previous = selection(",".join(h["selected"]) or "core")
    selected = selection(args.services) if args.services is not None else previous
    issues = []
    config = settings()
    project = config.get("LOGIOS_PROJECT", os.getenv("LOGIOS_PROJECT", "logios"))
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", project):
        raise RuntimeError("Invalid Docker project.")
    if h.get("remoteDocker") or (h["docker"] and not h["localDocker"]):
        issues.append(
            "Use a local Docker socket on the target. For another host use --ssh."
        )
    elif not h["docker"]:
        issues.append(
            "Start Docker with the Compose plugin and check permissions on this host."
        )
    elif not existing:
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
    # Check only the public capability label. Never read a container's credentials.
    board = ""
    if existing and not issues and not config.get("LOGIOS_ORIGIN"):
        board = probe(
            "docker", "ps", "--filter", "label=com.docker.compose.project=" + project,
            "--filter", "label=com.docker.compose.service=board",
            "--format", '{{.ID}} {{.Label "app.logios.chatgpt"}}',
        )
    if getattr(args, "resume_only", False) and (
        not existing or selected != previous or args.reconfigure or args.new_only
        or config.get("LOGIOS_ORIGIN")
    ):
        issues.append("Resume requires an existing installation with the same services.")
    if existing and getattr(args, "new_only", False):
        issues.append("Logios is already installed. Connect to it instead.")
    if existing and previous != selected and not args.reconfigure:
        issues.append("Changing installed services requires --reconfigure.")
    if args.starter_models and "ai" not in selected:
        issues.append("Starter models require ai.")
    automation = h["automation"]
    if (
        not existing
        and args.n8n_port is None
        and "automation" not in selected
        and h["port"] == automation
    ):
        automation = 5680 if h["port"] == 5679 else 5679
    apps = h.get("appPorts") or app_ports(h["port"], args.apps_port)
    ports = {"dashboard": h["port"], "automation": automation, **apps}
    if not all(1 <= n <= 65535 for n in ports.values()) or (
        ("automation" in selected or args.n8n_port is not None)
        and h["port"] == automation
    ):
        issues.append("Choose two different ports in the range 1 to 65535.")
    else:
        issues.extend(port_issues(ports, selected, previous, existing, available))
    if existing and (
        (args.apps_port and args.apps_port != apps["gitea"])
        or (args.port and args.port != h["port"])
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
        plan_session=bool(re.fullmatch(r"[a-f0-9]+ session", board)),
        dashboard_update=bool(re.fullmatch(r"[a-f0-9]+", board)),
        services=selected,
        current=previous,
        ports=ports,
        apps={k: {**APPS[k], "port": ports.get(k)} for k in selected if k in APPS},
        private_https=bool(config.get("LOGIOS_ORIGIN")),
        starter_models=args.starter_models,
        issues=issues,
        action=(
            "install"
            if not existing
            else "configure"
            if previous != selected
            else "start"
        ),
    )


def execute(args):
    plan = plan_install(args)
    if args.action == "plan" or not plan["ok"]:
        return plan
    if args.action == "add-dictation":
        from .voice import add_dictation

        return add_dictation(plan)
    if args.action != "apply" and not plan["installed"]:
        return dict(plan, ok=False, state="absent", next="Run plan, then apply.")
    if args.action in ("backup", "verify-backup", "restore"):
        if "restic" not in plan["services"]:
            raise RuntimeError("Enable Restic in setup first.")
        extra = ["--into", args.into] if args.action == "restore" else []
        result = run_cli(args.action, *extra, timeout=None)
        if result.returncode:
            if result.stdout.startswith('{"error":'):
                raise RuntimeError(json.loads(result.stdout)["error"])
            raise RuntimeError(
                "Check Docker, service status, available space, the repository and the original restic.key."
            )
        return dict(
            ok=True,
            state={
                "verify-backup": "verified",
                "backup": "backed_up",
                "restore": "restored_stopped",
            }[args.action],
            project=plan["project"],
            **json.loads(result.stdout),
        )
    if args.action == "update-dashboard":
        if not plan["dashboard_update"]:
            return dict(plan, ok=False, state="blocked", next="Check the running private dashboard.")
        if run_cli("update-dashboard").returncode:
            return dict(plan, ok=False, state="failed", problem="compose")
        updated = plan_install(args)
        return dict(updated, ok=updated["plan_session"],
                    state="updated" if updated["plan_session"] else "failed")
    if args.action == "status":
        return inspect_stack(plan)
    if args.action == "stop":
        ok = run_cli("stop").returncode == 0
        return dict(plan, ok=ok, state="stopped" if ok else "failed")
    command = [plan["action"]]
    if plan["action"] != "start":
        command += ["--services", ",".join(plan["services"]) or "core", "--defer-model"]
    env = None
    if plan["action"] == "install":
        # A dashboard on 5679 can move the default n8n port even when n8n is off.
        env = dict(os.environ, LOGIOS_N8N_PORT=str(plan["ports"]["automation"]))
    code = run_cli(*command, env=env).returncode
    if code:
        return dict(
            plan,
            ok=False,
            state="failed",
            problem="network_pool" if code == NO_NETWORK_RANGE else "compose",
            next=(
                NETWORK_HINT
                if code == NO_NETWORK_RANGE
                else "Check Docker, available disk and ports, then retry apply."
            ),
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

    parser = argparse.ArgumentParser(
        prog="python3 logios.py " + argv[0],
        epilog="Manage dashboard connections with python3 logios.py agent services --help."
        if argv[0] == "agent"
        else None,
    )
    agent = argv[0] == "agent"
    if agent:
        parser.add_argument(
            "action",
            choices=(
                "plan",
                "apply",
                "update-dashboard",
                "add-dictation",
                "status",
                "stop",
                "backup",
                "verify-backup",
                "restore",
                "catalog",
            ),
        )
        parser.add_argument("--into", help="Restore into a new, stopped instance")
        parser.add_argument(
            "--services", help="core, or comma-separated " + ",".join(SERVICES)
        )
        parser.add_argument(
            "--starter-models", action="store_true", help="Download both Qwen models"
        )
        parser.add_argument(
            "--new-only",
            action="store_true",
            help="Refuse to start or change an existing installation",
        )
        parser.add_argument(
            "--resume-only",
            action="store_true",
            help="Start only an existing installation with the same saved services",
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
    parser.add_argument(
        "--apps-port", type=int, help="First of four consecutive private app ports"
    )
    parser.add_argument("--port", type=int, help="Dashboard port for first install")
    parser.add_argument(
        "--n8n-port", type=int, help="Automation port for first install"
    )
    parser.add_argument(
        "--setup-port", type=int, default=18786, help="Remote wizard port"
    )
    args = parser.parse_args(argv[1:])
    try:
        if agent and (args.action == "restore" or args.into is not None):
            if (
                args.action != "restore"
                or not args.into
                or args.into == args.instance
                or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,40}", args.into)
            ):
                raise RuntimeError("Use restore --into with a new instance name.")
        if agent and args.action == "catalog":
            from .hermes import GROUPS as providers

            print(
                json.dumps(
                    {
                        "ok": True,
                        "services": list(SERVICES),
                        "hermes_providers": providers,
                        "apps": APPS,
                        "connections": "agent services catalog",
                    }
                )
            )
            return 0
        if args.apps_port is not None:
            app_ports(8787, args.apps_port)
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
            and args.action not in ("apply", "plan")
            and (args.services or args.reconfigure or args.starter_models or args.new_only or args.resume_only)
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
                ("LOGIOS_APPS_PORT", args.apps_port),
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
