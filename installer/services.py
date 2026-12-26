"""Noninteractive read-only integrations. Forward credentials only on stdin."""

import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys

from . import ROOT, docker_endpoint, native_binary, settings
from .remote import ssh_base, validate_host


def snapshot_time(data):
    if not isinstance(data, list) or not data:
        raise ValueError("No snapshots in the Restic report.")
    stamps = []
    for item in data:
        if not isinstance(item, dict) or not isinstance(item.get("time"), str):
            raise ValueError("Expected Restic snapshots JSON.")
        value = re.sub(
            r"\.(\d+)",
            lambda m: "." + m[1][:6].ljust(6, "0"),
            item["time"].replace("Z", "+00:00"),
        )
        stamp = datetime.fromisoformat(value)
        if stamp.tzinfo is None:
            raise ValueError("Snapshot time needs a time zone.")
        stamps.append(int(stamp.timestamp() * 1000))
    return {"latest": max(stamps)}


def command(args):
    # Compose's default container name is project-board-1. Never select a
    # different instance when the requested one is unavailable.
    opts = [args.action, args.id or "", args.replace or ""]
    env = os.environ.copy()
    if args.ssh is not None:
        validate_host(args.ssh)
    if args.instance == "" or (args.port is not None and not 1 <= args.port <= 65535):
        raise ValueError()
    if args.preview:
        if args.ssh or args.instance:
            raise ValueError()
        env.setdefault("LOGIOS_HOME", str(Path.home() / ".local/share/logios-preview"))
        env["PORT"] = str(args.port or os.getenv("LOGIOS_PORT", "8787"))
        return [native_binary(), "service-client", *opts], env
    if args.port:
        raise ValueError()
    project = "logios"
    if args.instance:
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,40}", args.instance):
            raise ValueError()
        project += "-" + args.instance
    elif not args.ssh:
        project = settings().get("LOGIOS_PROJECT", os.getenv("LOGIOS_PROJECT", project))
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", project):
        raise ValueError()
    cmd = [
        "docker",
        "exec",
        "-i",
        project + "-board-1",
        "logios",
        "service-client",
        *opts,
    ]
    if args.ssh:
        # Check the effective Docker destination on the chosen SSH host before
        # forwarding any connector input to a container. Keep stdin for exec.
        guard = """if [ -n "${DOCKER_CONTEXT:-}" ] || [ -z "${DOCKER_HOST:-}" ]; then
  endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' </dev/null) || exit 2
else
  endpoint=$DOCKER_HOST
fi
case "$endpoint" in unix://*) ;; *) exit 2 ;; esac
exec """
        checked = shlex.join(["sh", "-c", guard + shlex.join(cmd)])
        return [*ssh_base(args.ssh, True), args.ssh, checked], env
    if not docker_endpoint().startswith(("unix://", "npipe://")):
        raise RuntimeError("Use a local Docker socket or specify --ssh.")
    return cmd, env


def run(args):
    catalog = json.loads((ROOT / "server/catalog.json").read_text(encoding="utf-8"))

    def valid(name):
        return name in catalog or re.fullmatch(
            r"custom-[a-z0-9][a-z0-9-]{0,47}", name or ""
        )

    if args.action == "list" and args.id is not None:
        raise ValueError()
    if args.replace is not None and (
        args.action not in ("save", "test") or not valid(args.replace)
    ):
        raise ValueError()
    if args.action == "catalog":
        if args.id and not valid(args.id):
            raise ValueError()
        return dict(
            ok=True,
            services=catalog
            if not args.id
            else {args.id: catalog.get(args.id, catalog["custom"])},
        )
    if args.action != "list" and not valid(args.id):
        raise RuntimeError("Choose a service ID from catalog or list.")
    if args.action == "discover" and not args.id.startswith("custom"):
        raise RuntimeError(
            "Use discover custom with the name, URL and optional authentication."
        )
    if args.action == "report" and args.id != "restic":
        raise RuntimeError("Use report restic with snapshots JSON on standard input.")
    cmd, env = command(args)
    payload = ""
    if args.action in ("test", "save", "report", "discover"):
        if sys.stdin.isatty():
            raise RuntimeError("Pipe a private JSON object on standard input.")
        raw = sys.stdin.read(8 * 1024 * 1024 + 1)
        if len(raw) > 8 * 1024 * 1024:
            raise RuntimeError("Limit service input to 8 MiB.")
        data = json.loads(raw)
        if args.action == "report":
            data = snapshot_time(data)
        if not isinstance(data, dict):
            raise ValueError()
        payload = json.dumps(data)
    proc = subprocess.run(
        cmd,
        input=payload,
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=50,
    )
    if proc.returncode not in (0, 1) or not proc.stdout:
        raise RuntimeError(
            "Check Docker, SSH, the instance name and the installed Logios version."
        )
    result = json.loads(proc.stdout)
    if not isinstance(result, dict) or result.get("ok") != (proc.returncode == 0):
        raise ValueError()
    return result


class ServiceParser(argparse.ArgumentParser):
    def error(self, message):
        # Argument errors can contain private text accidentally pasted by the user.
        raise ValueError()


def main(argv):
    parser = ServiceParser(
        prog="python3 logios.py agent services",
        description="Use catalog [ID] for field definitions. Pipe a JSON object to test, save or discover custom. Pipe a snapshots array to report restic.",
        allow_abbrev=False,
    )
    parser.add_argument(
        "action",
        choices=(
            "catalog",
            "list",
            "discover",
            "test",
            "save",
            "remove",
            "show",
            "hide",
            "report",
        ),
    )
    parser.add_argument("id", nargs="?", help="Service ID from catalog or list")
    parser.add_argument(
        "--replace", help="Replace an existing connection only after a successful test"
    )
    parser.add_argument("--ssh", help="SSH alias of the Docker host")
    parser.add_argument("--instance", help="Named Docker installation")
    parser.add_argument(
        "--preview", action="store_true", help="Use the local dashboard-only preview"
    )
    parser.add_argument("--port", type=int, help="Local preview port")
    try:
        result = run(parser.parse_args(argv))
    except RecursionError:
        result = dict(ok=False, error="JSON input too deeply nested.")
    except RuntimeError as err:
        result = dict(ok=False, error=str(err))
    except (OSError, ValueError, OverflowError, subprocess.SubprocessError):
        result = dict(
            ok=False,
            error="Check the service ID, JSON input and target. See agent services --help.",
        )
    print(json.dumps(result, separators=(",", ":")))
    return 0 if result["ok"] else 1
