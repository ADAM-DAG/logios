"""Owner-requested local dashboard snapshots. The board never sees the password."""

import json
import os
import secrets
import subprocess

from .services import snapshot_time

SCRIPT = """
umask 077
cat >/tmp/password
backup() { restic --no-cache -r /repository -p /tmp/password "$@"; }
if [ "$1" = verify ]; then
    backup check >/dev/null
else
    if [ ! -f /repository/config ]; then
        backup init >/dev/null
    fi
    backup backup --host logios --tag dashboard /source >/dev/null
fi
backup snapshots --tag dashboard --host logios --json --latest 1
"""


def snapshot(base, env, root, home, verify):
    if "restic" not in env["COMPOSE_PROFILES"].split(","):
        raise RuntimeError("Enable Restic first.")
    password = home / "restic.key"
    if not verify and not password.exists():
        # Never silently replace a lost key for an initialized repository.
        subprocess.run(
            [
                *base,
                "run",
                "--rm",
                "--no-deps",
                "-T",
                "--entrypoint",
                "sh",
                "restic",
                "-ec",
                "test ! -e /repository/config",
            ],
            cwd=root,
            env=env,
            check=True,
        )
        with password.open("x") as out:
            out.write(secrets.token_urlsafe(40) + "\n")
    with password.open("rb") as stream:
        result = subprocess.run(
            [
                *base,
                "run",
                "--rm",
                "--no-deps",
                "-T",
                "--entrypoint",
                "sh",
                "restic",
                "-ec",
                SCRIPT,
                "logios",
                "verify" if verify else "backup",
            ],
            stdin=stream,
            stdout=subprocess.PIPE,
            cwd=root,
            env=env,
            check=True,
        )
    latest = snapshot_time(json.loads(result.stdout))["latest"]
    if not verify:
        subprocess.run(
            [*base, "exec", "-T", "board", "node", "server/backup.mjs", str(latest)],
            cwd=root,
            env=env,
            check=True,
        )
    print(json.dumps({"latest": latest}))
