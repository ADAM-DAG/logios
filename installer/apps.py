"""Approved Compose profiles. Only the local installer has Docker access."""

import subprocess
import urllib.request
from urllib.error import HTTPError

# Web apps get consecutive private ports in this fixed order. Do not reorder.
APPS = {
    "gitea": dict(
        name="Gitea",
        icon="GitBranch",
        detail="Host Git repositories and review code",
        version="28.5.0",
        license="MIT",
        path="/",
        guide="Choose SQLite, keep the server URL and create your administrator account.",
    ),
    "kuma": dict(
        name="Uptime Kuma",
        icon="Activity",
        detail="Monitor sites and services",
        version="2.5.13",
        license="MIT",
        path="/",
        guide="Choose SQLite and create an owner. Add monitors to a status page named home.",
    ),
    "vikunja": dict(
        name="Vikunja",
        icon="ListChecks",
        detail="Self-host tasks as an alternative to Enkrio",
        version="2.7.0",
        license="AGPL-3.0",
        path="/api/v1/info",
        guide="Register your account and create a read-only API token.",
    ),
    "homeassistant": dict(
        name="Home Assistant",
        icon="House",
        detail="Run home automation without host or USB access",
        version="2026.12.3",
        license="Apache-2.0",
        path="/",
        guide="Create an owner and add devices by address. Automatic discovery can be limited.",
    ),
    "restic": dict(
        name="Restic",
        icon="DatabaseBackup",
        detail="Back up the full stack on demand",
        version="0.18.1",
        license="BSD-2-Clause",
        guide="Backups stop running services while saving all app data, settings and models. Keep the key separately.",
    ),
}
WEB = tuple(k for k, v in APPS.items() if "path" in v)
GROUPS = {
    "ai": ["hermes", "ollama"],
    "hermes": ["hermes-provider"],
    "voice": ["speech"],
    "automation": ["n8n"],
    **{k: [k] for k in APPS},
}
SERVICES = tuple(GROUPS)


def conflicting_ai(services):
    return "ai" in services and "hermes" in services


def app_ports(board, start=None):
    base = int(start) if start is not None else 20000 + board % 30000
    if not 1024 <= base <= 65536 - len(WEB):
        raise ValueError("Choose an app port between 1024 and 65532.")
    return {name: base + i for i, name in enumerate(WEB)}


def port_env(ports):
    return {"LOGIOS_" + k.upper() + "_PORT": str(v) for k, v in ports.items()}


def port_issues(ports, selected, previous, existing, available, setup=None):
    active = {"dashboard", *selected}
    used = {setup} if setup else set()
    issues = []
    for name, n in ports.items():
        if name not in active:
            continue
        if not 1 <= n <= 65535 or n in used:
            issues.append(f"Choose a different port for {name}.")
        elif (
            not existing or (name != "dashboard" and name not in previous)
        ) and not available(n):
            issues.append(
                f"Port {n} is in use on the target. Choose a different port for {name}."
            )
        used.add(n)
    return issues


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def app_health(base, env, root):
    """Check the selected container and private listener, independently of account setup."""
    ports = app_ports(int(env.get("LOGIOS_PORT", 8787)), env.get("LOGIOS_APPS_PORT"))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    result = {}
    for name in env["COMPOSE_PROFILES"].split(","):
        if name not in APPS:
            continue
        template = "{{.State.Status}}:{{.State.ExitCode}}"
        state = subprocess.run(
            [*base, "ps", "--all", "--quiet", name],
            env=env,
            cwd=root,
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout.strip()
        status = ""
        if state and state.isalnum():
            status = subprocess.run(
                ["docker", "inspect", "--format", template, state],
                env=env,
                cwd=root,
                capture_output=True,
                text=True,
                timeout=10,
            ).stdout.strip()
        up = name == "restic" and status == "exited:0"
        if name in WEB and status.startswith("running:"):
            try:
                with opener.open(
                    f"http://127.0.0.1:{ports[name]}{APPS[name]['path']}", timeout=3
                ) as res:
                    up = 200 <= res.status < 300
            except HTTPError as exc:
                up = exc.code in (301, 302, 303, 307, 308, 401)
                exc.close()
            except OSError:
                pass
        result["Installed " + APPS[name]["name"]] = "up" if up else "down"
    return result
