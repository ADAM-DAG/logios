"""Owner-only interactive Hermes setup. Never pipe sign-in output through the dashboard."""

import argparse
import json
import pkgutil
import re
import shlex
import subprocess
import sys

from .remote import ssh_base

GROUPS = json.loads(pkgutil.get_data("installer", "providers.json"))
PROVIDERS = tuple(key for group in GROUPS.values() for key in group)


# v1.0.8 has no provider argument to 'hermes model'. Enter the same provider
# flow as its picker. Hermes alone handles credentials, model discovery and
# persistence. The complete CLI is always available, including on other builds.
PICK = r"""
import argparse, os, sys
try:
    from hermes_cli.main import (
        _PROVIDER_MODEL_FLOWS, _GENERIC_API_KEY_PROVIDERS, _model_flow_api_key_provider,
    )
    from hermes_cli.config import load_config
    from hermes_cli.auth_model_picker import model_choice_save_count
    from hermes_cli.setup import run_setup_action_with_navigation
except ImportError:
    os.execlp("hermes", "hermes", "model", "--no-browser")

provider = sys.argv[1]
flow = _PROVIDER_MODEL_FLOWS.get(provider)
if not flow and provider not in _GENERIC_API_KEY_PROVIDERS:
    os.execlp("hermes", "hermes", "model", "--no-browser")
config = load_config()
model = config.get("model") or {}
current = model.get("default", "") if isinstance(model, dict) else str(model)
def choose():
    if flow:
        flow(config, current, argparse.Namespace(no_browser=True))
    else:
        _model_flow_api_key_provider(config, provider, current)
before = model_choice_save_count()
run_setup_action_with_navigation("Model & Provider", choose, cancelled_message="No change.")
if model_choice_save_count() == before and load_config().get("model") == model:
    sys.exit(20)
"""

# Sent as a fixed program, with data passed as argv. Resolve a single running
# container on the target, independent of the working directory or release.
RESOLVE = r"""
import os, re, subprocess, sys
from pathlib import Path
provider, instance, pick = sys.argv[1:]
project = "logios-" + instance if instance else "logios"
home = Path.home()/".config"/project
if not instance:
    home = Path(os.environ.get("LOGIOS_CONFIG", home))
settings = home/"stack.env"
if not settings.is_file():
    sys.exit("No Logios installation for this user. Check the host and instance.")
profiles = []
for line in settings.read_text().splitlines():
    if line.startswith("LOGIOS_PROJECT="):
        project = line.split("=", 1)[1]
    elif line.startswith("COMPOSE_PROFILES="):
        profiles = line.split("=", 1)[1].split(",")
if "hermes" not in profiles or "ai" in profiles:
    sys.exit("Enable Hermes with a provider in Docker setup first.")
if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", project):
    sys.exit("Invalid Logios project.")
def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()
endpoint = "" if os.getenv("DOCKER_CONTEXT") else os.getenv("DOCKER_HOST", "")
endpoint = endpoint or docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
if not endpoint.startswith(("unix://", "npipe://")):
    sys.exit("Select a local Docker socket on this machine.")
container = docker("ps", "--no-trunc", "-q",
                   "--filter", "label=com.docker.compose.project=" + project,
                   "--filter", "label=com.docker.compose.service=hermes-provider")
if not re.fullmatch("[a-f0-9]{64}", container):
    sys.exit("Expected one running Logios Hermes provider container. Check the installation.")
"""

TARGET = RESOLVE + r"""
command = ["docker", "exec", "-it", "--user", "hermes", "-e", "HOME=/opt/data", container]
if provider == "all":
    command += ["hermes", "model", "--no-browser"]
else:
    command += ["/opt/hermes/.venv/bin/python", "-c", pick, provider]
result = subprocess.call(command)
if result == 20:
    sys.exit("No model selected. The gateway was left running.")
if result:
    sys.exit("Hermes setup stopped. Retry or choose All providers.")
if input("Saved a model? Restart this Hermes gateway to use it? [y/N] ").strip().lower() in ("y", "yes"):
    docker("restart", container)
    print("Hermes restarted. In Logios, open AI defaults, select Hermes and run Test chat.")
else:
    print("Gateway left running. Restart it to apply changes.")
"""


def command(provider, host=None, instance=""):
    if provider not in PROVIDERS:
        raise ValueError("Unknown Hermes provider.")
    args = ["-I", "-c", TARGET, provider, instance, PICK]
    if not host:
        return [sys.executable, *args]
    return [*ssh_base(host, False, interactive=True), host, shlex.join(["python3", *args])]


def main(argv):
    parser = argparse.ArgumentParser(prog="python3 logios.py hermes", description="Choose your Hermes provider privately.")
    parser.add_argument("--provider", choices=PROVIDERS, default="all")
    parser.add_argument("--ssh")
    parser.add_argument("--instance", default="")
    args = parser.parse_args(argv)
    if args.instance:
        if not re.fullmatch("[a-z0-9][a-z0-9_-]{0,40}", args.instance):
            parser.error("Invalid Logios instance.")
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        parser.error("Open a private interactive terminal to sign in.")
    try:
        return subprocess.call(command(args.provider, args.ssh, args.instance))
    except (OSError, RuntimeError) as error:
        sys.exit(str(error))
