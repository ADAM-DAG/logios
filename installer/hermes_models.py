"""Read or change the active Hermes model through the owner's SSH connection."""

import json
import os
import shlex

from .hermes import RESOLVE
from .remote import ssh_base

# Only return public catalog identifiers. Keep credentials, settings, provider
# logs and untrusted model descriptions out of the Mac/dashboard bridge.
WORKER = r"""
import json, os, re, signal, sys
output = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
signal.alarm(40)
from hermes_cli.config import load_config, set_config_value
from hermes_cli.models import curated_models_for_provider

def valid(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9._:/+-]{1,160}", value)

def profile():
    config = load_config()
    model = config.get("model")
    if config.get("platform_toolsets", {}).get("api_server") != [] or not isinstance(model, dict):
        sys.exit(1)
    provider, current = model.get("provider"), model.get("default")
    if not valid(provider) or not valid(current):
        sys.exit(1)
    return provider, current

request = json.loads(sys.argv[1])
provider, current = profile()
models = list(dict.fromkeys(name for name, _ in curated_models_for_provider(provider) if valid(name)))[:1024]
if not models:
    sys.exit(1)
if request:
    selected = request["selected"]
    if (selected not in models or selected == current or
            (request["provider"], request["current"]) != (provider, current) or profile() != (provider, current)):
        sys.exit(1)
    set_config_value("model.default", selected)
    if profile() != (provider, selected):
        sys.exit(1)
    current = selected
print(json.dumps(dict(provider=provider, current=current, models=models)), file=output, flush=True)
"""

REMOTE = RESOLVE + r"""
# logios_hermes_models
import json
request = json.loads(provider)
result = json.loads(docker("exec", "--user", "hermes", "-e", "HOME=/opt/data", container,
                           "/opt/hermes/.venv/bin/python", "-c", pick, provider))
if request:
    if result["current"] != request["selected"] or result["provider"] != request["provider"]:
        sys.exit(1)
    docker("restart", container)
    if docker("inspect", "-f", "{{.State.Running}}", container) != "true":
        sys.exit(1)
print(json.dumps(result))
"""


def launch(host, *change):
    request = {}
    if change:
        provider, current, selected = change
        request = dict(provider=provider, current=current, selected=selected)
    command = shlex.join(["python3", "-I", "-c", REMOTE, json.dumps(request), "", WORKER])
    os.execvp("ssh", [*ssh_base(host, True), host, command])
