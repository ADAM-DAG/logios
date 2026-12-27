"""One private SSH session per device login. Only the device challenge and
eligible model names leave Hermes. The user approves the model and restart.
"""

import os
import shlex

from .hermes import RESOLVE
from .remote import ssh_base

PROVIDERS = ("nous", "xai-oauth", "minimax-oauth")

# Use the device-flow implementation in the pinned Hermes image without
# starting its web server or forwarding a port. Keep library output private.
WORKER = r"""
import asyncio, json, os, re, select, signal, sys
output = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
signal.alarm(900)

def send(**fields):
    print(json.dumps(fields), file=output, flush=True)

async def login(provider):
    from hermes_cli.web_routers.oauth import _start_device_code_flow, poll_oauth_session
    from hermes_cli.models import curated_models_for_provider
    from hermes_cli.auth import PROVIDER_REGISTRY
    from hermes_cli.model_setup_flows_common import _activate_provider_model
    from hermes_cli.config import load_config

    def check_profile():
        config = load_config()
        if config.get("platform_toolsets", {}).get("api_server") != []:
            sys.exit(1)
        return config

    check_profile()
    challenge = await _start_device_code_flow(provider)
    send(phase="device", code=challenge["user_code"], url=challenge["verification_url"])
    while True:
        if select.select([sys.stdin], [], [], 0)[0]:
            sys.exit(1)  # closed window or premature input
        result = await poll_oauth_session(provider, challenge["session_id"], wait=1)
        if result["status"] == "approved":
            break
        if result["status"] != "pending":
            sys.exit(1)
    send(phase="authorized")
    choices = [name for name, _ in curated_models_for_provider(provider)
               if re.fullmatch(r"[a-zA-Z0-9._:/+-]{1,160}", name)]
    # Keep GPT options available when the Nous catalog exceeds the bridge limit.
    if provider == "nous" and len(choices) > 100:
        is_gpt = re.compile(r"^(?:openai/)?gpt-\d", re.I).match
        # Preserve the default and the order of the other entries.
        priority = sorted(range(1, len(choices)), key=lambda i: not is_gpt(choices[i]))
        choices = [choices[0]] + [choices[i] for i in sorted(priority[:99])]
    choices = choices[:100]
    if not choices:
        sys.exit(1)
    send(phase="models", models=choices)
    answer = sys.stdin.readline(5)
    if not re.fullmatch(r"[0-9]{1,2}\n", answer) or int(answer) >= len(choices):
        sys.exit(1)
    model = choices[int(answer)]
    check_profile()
    _activate_provider_model(model, provider, PROVIDER_REGISTRY[provider].inference_base_url, "")
    saved = check_profile()["model"]
    if saved.get("provider") != provider or saved.get("default") != model:
        sys.exit(1)

asyncio.run(login(sys.argv[1]))
"""

REMOTE = RESOLVE + r"""
# logios_hermes_login
result = subprocess.call(["docker", "exec", "-i", "--user", "hermes", "-e", "HOME=/opt/data",
                          container, "/opt/hermes/.venv/bin/python", "-c", pick, provider])
if result:
    sys.exit(1)
docker("restart", container)
if docker("inspect", "-f", "{{.State.Running}}", container) != "true":
    sys.exit(1)
print('{"phase":"connected"}', flush=True)
"""


def launch(host, provider):
    if provider not in PROVIDERS:
        raise ValueError("Unsupported device login.")
    command = shlex.join(["python3", "-I", "-c", REMOTE, provider, "", WORKER])
    os.execvp("ssh", [*ssh_base(host, True), host, command])
