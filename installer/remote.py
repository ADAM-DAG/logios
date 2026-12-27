"""SSH transport for the installer. No shell or SSH endpoint in the web UI."""

import hashlib
import io
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import webbrowser
import zipfile

from . import ROOT, port, settings
from .apps import WEB

HOST = r"(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*"


def validate_host(host):
    if not re.fullmatch(HOST, host) or len(host) > 255:
        raise RuntimeError(
            "Use an SSH alias, hostname or user@host. Put custom ports in SSH config."
        )


def bundle(root=ROOT):
    # A release manifest excludes .env files, symlinks, local changes and untracked files.
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        manifest = (root / "installer/server.sha256").read_text()
        for line in manifest.splitlines():
            digest, name = line.split("  ", 1)
            path = root / name
            if (
                not re.fullmatch(r"[a-zA-Z0-9._/-]+", name)
                or path.resolve() != path
                or root not in path.parents
                or ".." in path.parts
                or path.is_symlink()
            ):
                raise RuntimeError("Unsafe path in the server manifest.")
            content = path.read_bytes()
            if hashlib.sha256(content).hexdigest() != digest:
                raise RuntimeError(
                    f"Local file changed: {name}. Use a clean Logios release."
                )
            entry = zipfile.ZipInfo(name)
            archive.writestr(entry, content, compress_type=zipfile.ZIP_DEFLATED)
    return data.getvalue()


# The target needs Python, not Git, unzip, rsync or a GitHub access token.
RECEIVE = r"""
import hashlib, io, os, pathlib, subprocess, sys, tempfile, zipfile
if sys.version_info < (3, 9):
    sys.exit(3)
os.umask(0o077)
data = sys.stdin.buffer.read()
if hashlib.sha256(data).hexdigest() != sys.argv[1]:
    sys.exit(4)
persist = sys.argv[2] == "save"
base = pathlib.Path.home()/".local/share/logios/releases" if persist else None
if base:
    base.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=base) as tmp:
    dest = pathlib.Path(tmp)/"source"
    # The release is private. Files copied into images must be readable by non-root users.
    dest.mkdir(mode=0o700)
    os.umask(0o022)
    zipfile.ZipFile(io.BytesIO(data)).extractall(dest)
    os.umask(0o077)
    if base:
        release = base/sys.argv[1]
        if not release.exists():
            dest.rename(release)
        dest = release
    sys.exit(subprocess.call([sys.executable, "-B", "logios.py", "agent", *sys.argv[3:]], cwd=dest))
"""


def ssh_base(host, agent, *, interactive=False):
    validate_host(host)
    cmd = [
        "ssh",
        "-t" if interactive else "-T",
        "-o",
        "ConnectTimeout=12",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        "ControlPath=none",
        "-o",
        "ServerAliveInterval=30",
        "-o",
        "ForwardAgent=no",
    ]
    # Pinned by the Mac's one-time pairing assistant. Never let an SSH
    # config alias redirect a paired address or silently trust a new key.
    profile = Path.home() / ".local/share/logios-rust"
    pin = profile / ("linux-" + hashlib.sha256(host.encode()).hexdigest())
    paired = pin.exists()
    if paired:
        identity = pin.with_suffix(".id").read_text()
        if not re.fullmatch("[a-f0-9]{64}", identity) or any(
            c in str(pin) for c in '"\\\n\r$'
        ):
            raise RuntimeError("Invalid Logios pairing. Pair this machine again.")
        known = str(pin).replace("%", "%%")
        cmd.extend([
            "-F", "/dev/null", "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none",
            "-o", "GlobalKnownHostsFile=/dev/null", "-o", f'UserKnownHostsFile="{known}"',
            "-i", str(profile / ("linux-" + identity)),
        ])
    if agent or paired:
        cmd += ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes"]
    return cmd


def agent_options(args):
    opts = [getattr(args, "action", "plan")]
    for name in (
        "instance",
        "into",
        "port",
        "n8n_port",
        "apps_port",
        "services",
        "starter_models",
        "reconfigure",
        "new_only",
        "resume_only",
    ):
        value = getattr(args, name, None)
        if value is not None and value is not False:
            opts.append("--" + name.replace("_", "-"))
            if value is not True:
                opts.append(str(value))
    return opts


def transfer(mode, args):
    data = bundle()
    revision = hashlib.sha256(data).hexdigest()
    save = mode != "agent" or args.action in ("apply", "update-dashboard")
    command = shlex.join(
        [
            "python3",
            "-c",
            RECEIVE,
            revision,
            "save" if save else "preview",
            *agent_options(args),
        ]
    )
    run = subprocess.run(
        [*ssh_base(args.ssh, mode in ("agent", "native")), args.ssh, command],
        input=data,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL if mode == "agent" else None,
        timeout=None
        if mode == "agent" and args.action in ("backup", "verify-backup", "restore")
        else 8000
        if (save and mode != "native") or (mode == "agent" and args.action == "add-dictation")
        else 120,
    )
    if run.returncode == 255:
        raise RuntimeError(
            "SSH failed. Verify the host key, access and SSH alias in Terminal first."
        )
    if run.returncode == 3 or run.returncode == 127:
        raise RuntimeError("Install Python 3.9 or later on the SSH host.")
    try:
        result = json.loads(run.stdout)
        if not isinstance(result, dict) or run.returncode != int(not result["ok"]):
            raise ValueError()
    except (ValueError, KeyError):
        raise RuntimeError(
            "No valid result from the target. Check Python 3.9+, free disk and SSH login scripts."
        )
    return revision, result


def open_private(url):
    if os.getenv("LOGIOS_NO_BROWSER") or not webbrowser.open(url):
        print("Private sign-in link (do not share):", url, flush=True)


def app_tunnel(host, names, mapping):
    # The wizard only knows the user's selection after the first tunnel is open.
    # Forward exactly the chosen web apps. Never accept ports from terminal text.
    ids = names.split(",")
    if not ids or not set(ids) <= set(WEB) or len(set(ids)) != len(ids):
        raise RuntimeError("Invalid app selection from the setup host.")
    cmd = ssh_base(host, True)
    for name in ids:
        n = mapping[name]
        if type(n) is not int or not 1024 <= n <= 65535:
            raise RuntimeError("Invalid app port.")
        cmd.extend(["-L", f"127.0.0.1:{n}:127.0.0.1:{n}"])
    child = subprocess.Popen(
        [*cmd, host, "echo ready && cat >/dev/null"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    if child.stdout.readline().strip() == "ready":
        return child
    child.terminate()
    child.wait()
    return None


def _native_link(url, tunnel=None):
    """Private pipe to the Mac shell. Closing its input releases the SSH tunnel."""
    import select

    print(url, flush=True)
    if tunnel is None:
        sys.stdin.buffer.read(1)
    else:
        # A tunnel has no further protocol messages. Exit on disconnect or app close.
        select.select([sys.stdin, tunnel.stdout], [], [])


def dispatch(mode, args):
    native = mode == "native"
    if not args.ssh:
        from .agent import run_cli

        if settings().get("LOGIOS_ORIGIN"):
            raise RuntimeError("Open your private HTTPS address and sign in there.")
        ticket = run_cli("ticket").stdout.strip()
        if not re.fullmatch("[a-f0-9]{64}", ticket):
            raise RuntimeError("Start Logios before connecting.")
        url = f"http://127.0.0.1:{port('LOGIOS_PORT', 8787)}/#ticket={ticket}"
        if native:
            return _native_link(url)
        open_private(url)
        return
    revision, result = transfer(mode, args)
    if mode == "agent":
        return result
    if not result["ok"]:
        raise RuntimeError(" ".join(result["issues"]))
    setup = mode == "remote"
    if not setup and (not result["installed"] or result["private_https"]):
        raise RuntimeError(
            "Run setup first or sign in at the configured private HTTPS address."
        )
    board, automation = (result["ports"][key] for key in ("dashboard", "automation"))
    ports = [board]
    if setup:
        ports.append(args.setup_port)
    else:
        ports.extend(
            result["ports"][name] for name in WEB if name in result["services"]
        )
    if (setup and automation != board) or "automation" in result["services"]:
        ports.append(automation)
    if not all(type(p) is int and 1 <= p <= 65535 for p in ports) or len(ports) != len(
        set(ports)
    ):
        raise RuntimeError(
            "Use different, valid ports for setup, dashboard and automations."
        )
    if native and any(p < 1024 for p in ports):
        raise RuntimeError("Use unprivileged ports for the Mac dashboard.")
    ssh = ssh_base(args.ssh, native)
    for p in ports:
        # OpenSSH can reuse a just-closed tunnel. ExitOnForwardFailure handles busy ports.
        ssh.extend(["-L", f"127.0.0.1:{p}:127.0.0.1:{p}"])
    env = [
        f"LOGIOS_SETUP_PORT={args.setup_port}",
        f"LOGIOS_PORT={board}",
        f"LOGIOS_N8N_PORT={automation}",
    ]
    if setup:
        env.extend(
            [
                "LOGIOS_WIZARD_TUNNEL=1",
                f"LOGIOS_APPS_PORT={int(result['ports']['gitea'])}",
            ]
        )
    if args.instance:
        env.extend(
            [
                f'LOGIOS_CONFIG="$HOME/.config/logios-{args.instance}"',
                f"LOGIOS_PROJECT=logios-{args.instance}",
                f"LOGIOS_WIZARD_INSTANCE={args.instance}",
            ]
        )
    # Hold the SSH connection after the wizard exits, until the user closes Terminal.
    command = (
        f'cd "$HOME/.local/share/logios/releases/{revision}" && '
        + " ".join(env)
        + " python3 -B logios.py "
        + ("setup" if setup else "ticket")
        + " && cat >/dev/null"
    )
    apps = None
    with subprocess.Popen(
        [*ssh, args.ssh, command],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as tunnel:
        try:
            if native:
                import select

                if not select.select([tunnel.stdout], [], [], 45)[0]:
                    raise RuntimeError("The dashboard did not respond.")
            line = tunnel.stdout.readline().strip()
            if setup:
                url = line.split(" ")[-1]
                if not re.fullmatch(
                    rf"http://127\.0\.0\.1:{args.setup_port}/#[A-Za-z0-9_-]+", url
                ):
                    raise RuntimeError(
                        "The remote wizard could not start. Check SSH and the setup port."
                    )
            else:
                if not re.fullmatch("[a-f0-9]{64}", line):
                    raise RuntimeError(
                        "The remote dashboard is unavailable. Check agent status."
                    )
                url = f"http://127.0.0.1:{board}/#ticket={line}"
            if native:
                return _native_link(url, tunnel)
            print(
                "Connected over SSH. Keep this window open. Control-C closes the tunnel.",
                flush=True,
            )
            open_private(url)
            for line in tunnel.stdout:
                if setup and line.startswith("LOGIOS_APPS ") and apps is None:
                    apps = app_tunnel(
                        args.ssh, line.strip().split(" ", 1)[1], result["ports"]
                    )
                    tunnel.stdin.write("ready\n" if apps else "failed\n")
                    tunnel.stdin.flush()
            if tunnel.wait():
                raise RuntimeError(
                    "SSH disconnected. Run connect to reopen the tunnel."
                )
        except KeyboardInterrupt:
            pass
        finally:
            if apps is not None:
                apps.terminate()
                apps.wait()
            if tunnel.poll() is None:
                tunnel.terminate()
