#!/usr/bin/env python3
"""Manage a private Compose project. No generated credentials in the checkout."""

import argparse
import atexit
from contextlib import ExitStack
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time

from installer import docker_endpoint
from installer.apps import GROUPS, SERVICES, app_ports, conflicting_ai, port_env, app_health

root = Path(__file__).resolve().parent
if sys.argv[1:2] == ["hermes"]:
    from installer.hermes import main

    sys.exit(main(sys.argv[2:]))
if sys.argv[1:3] == ["agent", "services"]:
    from installer.services import main

    sys.exit(main(sys.argv[3:]))
if sys.argv[1:2] in (["agent"], ["remote"], ["connect"]):
    from installer.agent import main

    sys.exit(main(sys.argv[1:]))
parser = argparse.ArgumentParser(
    epilog=(
        "For automated Docker setup see agent --help. Use remote HOST for the "
        "SSH wizard or connect [--ssh HOST] for private sign-in."
    )
)
parser.add_argument(
    "command",
    nargs="?",
    default="setup",
    choices=[
        "setup",
        "configure",
        "ticket",
        "install",
        "start",
        "stop",
        "status",
        "key",
        "rotate",
        "model",
        "backup",
        "verify-backup",
        "restore",
        "check",
        "update",
        "update-dashboard",
        "trust",
        "revoke",
        "provision",
        "freescout",
    ],
)
parser.add_argument("--services", help="core or comma-separated " + ",".join(SERVICES))
parser.add_argument("--into", help="New, unused instance name for restore")
parser.add_argument("--model", choices=["chat", "vision", "both"], default="both")
parser.add_argument("--phone", default="")
parser.add_argument("--managed-only", action="store_true", help=argparse.SUPPRESS)
parser.add_argument("--defer-model", action="store_true", help=argparse.SUPPRESS)
parser.add_argument("--container", help="FreeScout application container")
parser.add_argument("--app-dir", default="/www/html", help="FreeScout application root")
parser.add_argument(
    "--check-source",
    action="store_true",
    help="Check counts and file availability without exporting mail",
)
parser.add_argument(
    "--source-context", help="Read FreeScout from another Docker context"
)
parser.add_argument(
    "--source", default="freescout", help="Stable name for this FreeScout instance"
)
parser.add_argument(
    "--allow-missing", action="store_true", help="Allow missing attachment placeholders"
)
parser.add_argument(
    "--apply", action="store_true", help="Save a FreeScout import after preview"
)
parser.add_argument(
    "--dashboard-only", action="store_true", help="Import into the local Node dashboard"
)
args = parser.parse_args()
if bool(args.into) != (args.command == "restore"):
    sys.exit("Use restore --into NEW_INSTANCE.")
if args.command == "freescout":
    from installer.freescout import transfer

    if args.dashboard_only or args.check_source:
        transfer(root, args, [])
        sys.exit(0)
if args.command == "setup":
    from installer import launch

    launch()
    sys.exit(0)
if not docker_endpoint().startswith(("unix://", "npipe://")):
    sys.exit("Select a local Docker socket on this machine or use the SSH installer.")
os.umask(0o077)
home = Path(os.environ.get("LOGIOS_CONFIG", Path.home() / ".config/logios")).resolve()
if root == home or root in home.parents:
    sys.exit("Keep LOGIOS_CONFIG outside the checkout")
home.mkdir(mode=0o700, parents=True, exist_ok=True)
settings = home / "stack.env"
if args.command in (
    "install",
    "start",
    "update",
    "update-dashboard",
    "configure",
    "stop",
    "model",
    "backup",
    "verify-backup",
    "restore",
):
    from installer.backup import project_lock

    lock = ExitStack()
    try:
        lock.enter_context(project_lock(home))
    except RuntimeError as err:
        sys.exit(str(err))
    atexit.register(lock.close)
if args.command == "install":
    if settings.exists():
        sys.exit("Already installed. Use start or update.")
    selection = args.services
    if selection is None:
        selection = (
            input("Services [ai,voice] or core for just the dashboard: ").strip()
            or "ai,voice"
        )
    if not set(selection.split(",")) <= set(SERVICES) and selection != "core":
        sys.exit("Unknown service")
    if conflicting_ai(selection.split(",")):
        sys.exit("Choose hermes or ai, not both.")
    overrides = {}
    for name in (
        "LOGIOS_PORT",
        "LOGIOS_N8N_PORT",
        "LOGIOS_APPS_PORT",
        "LOGIOS_PROJECT",
    ):
        if name not in os.environ:
            continue
        value = os.environ[name]
        if name == "LOGIOS_PROJECT":
            if (
                not value
                or not value[0].isalnum()
                or not all(
                    c.isascii() and (c.islower() or c.isdigit() or c in "-_")
                    for c in value
                )
            ):
                sys.exit("Invalid " + name)
        elif not value.isascii() or not value.isdigit() or not 1 <= int(value) <= 65535:
            sys.exit("Invalid " + name)
        overrides[name] = value
    overrides["LOGIOS_APPS_PORT"] = str(
        app_ports(
            int(overrides.get("LOGIOS_PORT", 8787)), overrides.get("LOGIOS_APPS_PORT")
        )["gitea"]
    )
    with settings.open("x") as f:
        print("COMPOSE_PROFILES=" + ("" if selection == "core" else selection), file=f)
        for name, value in overrides.items():
            print(name + "=" + value, file=f)
        for name in ("HERMES", "SPEECH", "VIKUNJA"):
            print(f"LOGIOS_{name}_KEY={secrets.token_hex(32)}", file=f)
if not settings.exists():
    sys.exit("Run install first.")
env = os.environ.copy()
for line in settings.read_text().splitlines():
    if line and not line.startswith("#"):
        k, v = line.split("=", 1)
        env[k] = v
ports = app_ports(int(env.get("LOGIOS_PORT", 8787)), env.get("LOGIOS_APPS_PORT"))
env.update(port_env(ports))
base = [
    "docker",
    "compose",
    "-f",
    "compose.yaml",
    "-p",
    env.get("LOGIOS_PROJECT", "logios"),
    "--env-file",
    str(settings),
]


if env.get("LOGIOS_DEFAULT_SUBNET"):
    base.extend(["-f", "deploy/networks.compose.yaml"])

if env.get("LOGIOS_PHONE_HOST"):
    base.extend(["-f", "deploy/phone.compose.yaml"])

if env.get("LOGIOS_REPORT_DIR"):
    base.extend(["-f", "deploy/t3.compose.yaml"])


if args.command == "freescout":
    transfer(root, args, base + ["exec", "-T", "board"])
    sys.exit(0)


def compose(*words):
    subprocess.run(base + list(words), cwd=root, env=env, check=True)


def configure(selection):
    if not selection or (
        selection != "core" and not set(selection.split(",")) <= set(SERVICES)
    ):
        sys.exit("Choose core or a selection of " + ",".join(SERVICES))
    updated = "" if selection == "core" else selection
    if conflicting_ai(updated.split(",")):
        sys.exit("Choose hermes or ai, not both.")
    removed = set(env["COMPOSE_PROFILES"].split(",")) - set(updated.split(","))
    groups = GROUPS
    stop = [name for group in removed for name in groups.get(group, [])]
    # Resolve and download new apps before stopping anything.
    for name in set(updated.split(",")) - set(env["COMPOSE_PROFILES"].split(",")):
        if name in ports or name == "restic":
            if name == "vikunja":
                compose("--profile", name, "pull", "tasks-init")
            compose("--profile", name, "pull", name)
    if stop:
        compose("stop", *stop)
    text = settings.read_text().splitlines()
    temp = settings.with_name("stack-" + secrets.token_hex(8) + ".tmp")
    with temp.open("x") as f:
        for line in text:
            print(
                (
                    "COMPOSE_PROFILES=" + updated
                    if line.startswith("COMPOSE_PROFILES=")
                    else line
                ),
                file=f,
            )
        if not any(row.startswith("LOGIOS_VIKUNJA_KEY=") for row in text):
            env["LOGIOS_VIKUNJA_KEY"] = secrets.token_hex(32)
            print("LOGIOS_VIKUNJA_KEY=" + env["LOGIOS_VIKUNJA_KEY"], file=f)
        if not any(row.startswith("LOGIOS_APPS_PORT=") for row in text):
            print("LOGIOS_APPS_PORT=" + str(ports["gitea"]), file=f)
    temp.replace(settings)
    env["COMPOSE_PROFILES"] = updated


def pull_model():
    for kind, model in (
        ("chat", "qwen3:4b-instruct-2507-q4_K_M"),
        ("vision", "qwen3-vl:2b"),
    ):
        if args.command == "model" and args.model not in (kind, "both"):
            continue
        if (
            args.defer_model
            and subprocess.run(
                base + ["exec", "-T", "ollama", "ollama", "show", model],
                cwd=root,
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            ).returncode
            == 0
        ):
            continue
        compose("exec", "-T", "ollama", "ollama", "pull", model)


try:
    if args.command == "configure":
        configure(args.services)
    if args.command in ("install", "start", "configure", "update", "update-dashboard"):
        from installer.networks import start_stack

        if args.command == "update-dashboard":
            if env.get("LOGIOS_ORIGIN"):
                sys.exit("Use the existing private HTTPS dashboard.")
            compose("up", "-d", "--no-deps", "--build", "board")
        else:
            start_stack(base, env, settings)
        for _ in range(60):
            result = subprocess.run(
                base + ["exec", "-T", "board", "logios", "health"],
                cwd=root,
                env=env,
                stderr=subprocess.DEVNULL,
            )
            if result.returncode == 0:
                break
            time.sleep(1)
        else:
            sys.exit("Board not ready. Check status and Docker logs.")
        print(
            "Open http://localhost:"
            + env.get("LOGIOS_PORT", "8787")
            + " and run python3 logios.py key in a private terminal.",
            flush=True,
        )
        if (
            "ai" in env["COMPOSE_PROFILES"]
            and args.command in ("install", "configure")
            and not args.defer_model
        ):
            pull_model()
    elif args.command in ("key", "rotate", "trust", "revoke", "ticket"):
        compose(
            "exec", "-T", "board", "logios", args.command, args.phone
        )
    elif args.command == "provision":
        for name in ("apns.p8", "apns.json", "smtp.json"):
            file = home / name
            if file.is_file():
                with file.open("rb") as stream:
                    subprocess.run(
                        base
                        + ["exec", "-T", "board", "logios", "provision", name],
                        cwd=root,
                        env=env,
                        stdin=stream,
                        check=True,
                    )
                print("Installed", name)
    elif args.command in ("backup", "verify-backup", "restore"):
        import tarfile
        from installer.backup import snapshot
        from installer import checks

        try:
            if not checks()["localDocker"]:
                raise RuntimeError("Use a local Docker socket on the target.")
            print(json.dumps(snapshot(base, env, root, home, args.command, args.into)))
        except RuntimeError as err:
            print(json.dumps({"error": str(err)}))
            sys.exit(1)
        except (ValueError, OSError, subprocess.SubprocessError, tarfile.TarError):
            sys.exit(
                "Check Restic, disk space, the original restic.key and service status."
            )
    elif args.command == "model":
        pull_model()
    elif args.command == "stop":
        compose("stop")
    elif args.command == "check":
        compose("config", "--quiet")
        apps = app_health(base, env, root)
        for label, status in apps.items():
            print(label, status, flush=True)
        extra = ["--managed-only"] if args.managed_only else []
        compose("exec", "-T", "board", "logios", "check", *extra)
        if "down" in apps.values():
            sys.exit(1)
    else:
        compose("ps")
except subprocess.CalledProcessError as error:
    sys.exit(error.returncode)
