#!/usr/bin/env python3
"""Manage a private Compose project. No generated credentials in the checkout."""
import argparse
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("command", choices=["install", "start", "stop", "status", "key", "rotate", "model", "check", "update", "trust", "revoke", "provision"])
parser.add_argument("--services", help="comma-separated ai,voice,automation or core")
parser.add_argument("--phone", default="")
args = parser.parse_args()
os.umask(0o077)
home = Path(os.environ.get("LOGIOS_CONFIG", Path.home() / ".config/logios")).resolve()
if root == home or root in home.parents:
    sys.exit("Keep LOGIOS_CONFIG outside the checkout")
home.mkdir(mode=0o700, parents=True, exist_ok=True)
settings = home / "stack.env"
if args.command == "install":
    if settings.exists():
        sys.exit("Already installed. Use start or update.")
    selection = args.services
    if not selection:
        selection = input("Services [ai,voice,automation] or core for just the dashboard: ").strip() or "ai,voice,automation"
    if not set(selection.split(",")) <= {"ai", "voice", "automation"} and selection != "core":
        sys.exit("Unknown service")
    with settings.open("x") as f:
        print("COMPOSE_PROFILES=" + ("" if selection == "core" else selection), file=f)
        for name in ("HERMES", "SPEECH"):
            print(f"LOGIOS_{name}_KEY={secrets.token_hex(32)}", file=f)
if not settings.exists():
    sys.exit("Run install first.")
env = os.environ.copy()
for line in settings.read_text().splitlines():
    if line and not line.startswith("#"):
        k, v = line.split("=", 1)
        env[k] = v
base = ["docker", "compose", "-f", "compose.yaml", "-p", env.get("LOGIOS_PROJECT", "logios"), "--env-file", str(settings)]


if env.get("LOGIOS_REPORT_DIR"):
    base.extend(["-f", "deploy/t3.compose.yaml"])


def compose(*words):
    subprocess.run(base + list(words), cwd=root, env=env, check=True)


def pull_model():
    compose("exec", "-T", "ollama", "ollama", "pull", "qwen3:4b-instruct-2507-q4_K_M")


try:
    if args.command in ("install", "start", "update"):
        compose("up", "-d", "--build")
        for _ in range(60):
            result = subprocess.run(base + ["exec", "-T", "board", "node", "server/key.mjs", "check"], cwd=root, env=env, stderr=subprocess.DEVNULL)
            if result.returncode == 0:
                break
            time.sleep(1)
        else:
            sys.exit("Board not ready. Check status and Docker logs.")
        print("Open http://localhost:" + env.get("LOGIOS_PORT", "8787") + " and run python3 logios.py key in a private terminal.", flush=True)
        if "ai" in env["COMPOSE_PROFILES"] and args.command == "install":
            pull_model()
    elif args.command in ("key", "rotate", "trust", "revoke"):
        compose("exec", "-T", "board", "node", "server/key.mjs", args.command, args.phone)
    elif args.command == "provision":
        for name in ("apns.p8", "apns.json", "smtp.json"):
            file = home / name
            if file.is_file():
                with file.open("rb") as stream:
                    subprocess.run(base + ["exec", "-T", "board", "node", "server/provision.mjs", name],
                                   cwd=root, env=env, stdin=stream, check=True)
                print("Installed", name)
    elif args.command == "model":
        pull_model()
    elif args.command == "stop":
        compose("stop")
    elif args.command == "check":
        compose("config", "--quiet")
        compose("exec", "-T", "board", "node", "server/check.mjs")
    else:
        compose("ps")
except subprocess.CalledProcessError as error:
    sys.exit(error.returncode)
