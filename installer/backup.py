"""Cold, encrypted snapshots of a single Logios Compose project."""

from contextlib import contextmanager
import io
import json
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import tarfile
import time

from .apps import GROUPS, WEB, app_health
from .services import snapshot_time

# Include retained data from deselected profiles. Never mount an arbitrary
# project volume or the repository itself as backup input.
DATA = {
    "ai": ("agent", "models"),
    "hermes": ("provider-data",),
    "voice": ("speech",),
    "automation": ("workflows",),
    "gitea": ("git-data", "git-config"),
    "kuma": ("kuma-data",),
    "vikunja": ("tasks-db", "tasks-files"),
    "homeassistant": ("home-config",),
    "restic": (),
}
VOLUMES = {"board"}.union(*DATA.values())
SERVICES = {"board"}.union(*GROUPS.values()) - {"restic"}
CONFIG = (
    "stack.env",
    "apns.p8",
    "apns.json",
    "smtp.json",
    "voice/url",
    "voice/token",
    "voice/server.der",
    "voice/logios.pair.json",
)
LABEL = "com.docker.compose."
PREFIX = "/stack/volumes/"


@contextmanager
def project_lock(home):
    # The OS releases this lock even when a command is interrupted.
    with (home / "maintenance.lock").open("a+b") as lock:
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise RuntimeError(
                "Another Logios maintenance command is running."
            ) from None
        yield


def inventory(project, rows, profiles):
    found = set()
    for row in rows.splitlines():
        actual, _, name = row.partition(" ")
        if name not in VOLUMES | {"snapshots"} or actual != project + "_" + name:
            raise RuntimeError(
                "Unexpected project volume. Check Docker volume ownership."
            )
        found.add(name)
    required = {"board", "snapshots"}
    for profile in profiles:
        if profile not in DATA:
            raise RuntimeError("Unknown service profile.")
        required.update(DATA[profile])
    if not required <= found:
        raise RuntimeError(
            "Missing volumes for the selected services. Check this installation before backup."
        )
    return sorted(found - {"snapshots"})


def private_file(home, name):
    path = home / name
    if path.is_symlink() or path.parent.is_symlink() or not path.is_file():
        raise RuntimeError("Expected a regular private configuration file.")
    return path.read_bytes()


def packet(home, include_config=False):
    """Stream only known files via stdin. The password stays outside /stack."""
    files = {"tmp/password": private_file(home, "restic.key")}
    if not files["tmp/password"].strip():
        raise RuntimeError("Missing Restic password.")
    if include_config:
        for name in CONFIG:
            if name == "stack.env" or (home / name).exists():
                files["stack/config/" + name] = private_file(home, name)
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as archive:
        for name, value in files.items():
            entry = tarfile.TarInfo(name)
            entry.size, entry.mode = len(value), 0o600
            archive.addfile(entry, io.BytesIO(value))
    return stream.getvalue()


def restored_config(data, project):
    # Never extract arbitrary tar paths or symlinks on the host.
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
        for entry in archive:
            if entry.isdir():
                continue
            name = entry.name.removeprefix("./")
            if name not in CONFIG or not entry.isfile() or name in files:
                raise RuntimeError("Unexpected file in restored configuration.")
            files[name] = archive.extractfile(entry).read()
    if "stack.env" not in files:
        raise RuntimeError("Missing saved stack settings.")
    rows = files["stack.env"].decode().splitlines()
    rows = [r for r in rows if not r.startswith(("LOGIOS_PROJECT=", "LOGIOS_DEFAULT_SUBNET=", "LOGIOS_APPS_SUBNET="))]
    files["stack.env"] = (
        "\n".join([*rows, "LOGIOS_PROJECT=" + project]) + "\n"
    ).encode()
    return files


def describe(raw):
    records = json.loads(raw)
    if not records:
        raise RuntimeError(
            "No complete stack snapshot. Older dashboard snapshots remain available separately."
        )
    (group,) = records
    # Restic can return the latest snapshot for each distinct path set in
    # one host group. Adding an app changes that set. Compare timestamps
    # before checking the inventory so we never fall back to an older copy.
    snapshots = group.get("snapshots", [])
    if not snapshots:
        raise RuntimeError("No complete stack snapshot.")
    item = max(snapshots, key=lambda entry: snapshot_time([entry])["latest"])
    paths = set(item["paths"])
    names = sorted(k for k in VOLUMES if PREFIX + k in paths)
    if (
        "board" not in names
        or paths != {"/stack/config", *(PREFIX + k for k in names)}
        or not re.fullmatch("[a-f0-9]{64}", item["id"])
        or "stack" not in item["tags"]
    ):
        raise RuntimeError("Invalid stack snapshot inventory.")
    return dict(
        **snapshot_time([item]), scope="stack", snapshot=item["id"], volumes=names
    )


# /tmp and /stack/config are private memory filesystems. Incomplete Restic
# backups (including exit 3) must never be selectable for recovery.
PREAMBLE = """
umask 077
tar -xf - -C /
repo() { restic --no-cache -r /repository -p /tmp/password "$@"; }
"""
LATEST = """
repo snapshots --host "$1" --tag stack --group-by host --json --latest 1
"""
BACKUP = (
    """
project=$1
run=$2
shift 2
repo backup --host "$project" --tag "$run" /stack/config "$@" >/dev/null
repo tag --host "$project" --tag "$run" --set stack >/dev/null
set -- "$project"
"""
    + LATEST
)
RESTORE = """
repo restore "$1" --target /recovery --verify >/dev/null
tar -cf - -C /recovery/stack/config .
"""


class Stack:
    def __init__(self, base, env, root, home):
        self.base, self.env, self.root, self.home = base, env, root, home
        self.project = env.get("LOGIOS_PROJECT", "logios")
        self.profiles = env["COMPOSE_PROFILES"].split(",")
        if "restic" not in self.profiles or not re.fullmatch(
            r"[a-z0-9][a-z0-9_-]*", self.project
        ):
            raise RuntimeError("Enable Restic for this project first.")
        self.selector = "label=" + LABEL + "project=" + self.project
        images = self.run(*base, "config", "--images", "restic").splitlines()
        (self.image,) = [
            s
            for s in images
            if re.fullmatch(r"restic/restic:[\d.]+@sha256:[a-f0-9]{64}", s)
        ]

    def run(self, *args, data=None, binary=False):
        result = subprocess.run(
            args,
            cwd=self.root,
            env=self.env,
            input=data,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=os.name == "posix",
            check=True,
        )
        return result.stdout if binary else result.stdout.decode().strip()

    def volumes(self):
        rows = self.run(
            "docker",
            "volume",
            "ls",
            "--filter",
            self.selector,
            "--format",
            '{{.Name}} {{.Label "com.docker.compose.volume"}}',
        )
        return inventory(self.project, rows, self.profiles)

    def running(self):
        rows = self.run(
            "docker",
            "ps",
            "--no-trunc",
            "--filter",
            self.selector,
            "--format",
            '{{.ID}} {{.State}} {{.Label "com.docker.compose.service"}} {{.Label "com.docker.compose.oneoff"}}',
        )
        running = {}
        for row in rows.splitlines():
            cid, state, name, *oneoff = row.split()
            if (
                state != "running"
                or any(flag.lower() == "true" for flag in oneoff)
                or name not in SERVICES
                or not re.fullmatch("[a-f0-9]{64}", cid)
            ):
                raise RuntimeError(
                    "Wait for other project jobs to finish before backup."
                )
            running[cid] = name
        return running

    @contextmanager
    def stopped(self, names):
        running = self.running()

        # A failed stop may have stopped only part of the stack. Defer
        # cancellation until the original container IDs have resumed.
        interrupted = False

        def interrupt(*_):
            nonlocal interrupted
            interrupted = True

        previous = {
            s: signal.signal(s, interrupt)
            for s in (
                signal.SIGTERM,
                signal.SIGINT,
                *([signal.SIGHUP] if hasattr(signal, "SIGHUP") else []),
            )
        }
        try:
            if running:
                self.run("docker", "stop", "--time", "90", *running)
            if interrupted:
                raise KeyboardInterrupt
            mounts = [
                part
                for k in names
                for part in ("--filter", "volume=" + self.project + "_" + k)
            ]
            if self.run("docker", "ps", "-q", *mounts) or self.volumes() != names:
                raise RuntimeError(
                    "A volume is still in use or the project changed during backup."
                )
            yield set(running.values())
        finally:
            try:
                for s in previous:
                    signal.signal(s, signal.SIG_IGN)
                if running:
                    self.run("docker", "start", *running)
                    if not set(running) <= self.running().keys():
                        raise RuntimeError(
                            "Some services did not resume. Check agent status and start the project."
                        )
            except subprocess.CalledProcessError:
                raise RuntimeError(
                    "Could not resume all services. Check agent status and start the project."
                ) from None
            finally:
                for s, handler in previous.items():
                    signal.signal(s, handler)
        if interrupted:
            raise KeyboardInterrupt

    def job(self, script, *args, data=None, sources=(), target=None):
        cmd = [
            "docker",
            "run",
            "--rm",
            "-i",
            "--network",
            "none",
            "--read-only",
            "--security-opt",
            "no-new-privileges",
            "--tmpfs",
            "/tmp",
            "--tmpfs",
            "/stack/config",
            "--mount",
            f"type=volume,source={self.project}_snapshots,target=/repository,volume-nocopy",
        ]
        if target:
            cmd.extend(["--tmpfs", "/recovery"])
        for name in sources:
            volume = (target or self.project) + "_" + name
            path = ("/recovery" if target else "") + PREFIX + name
            mode = "" if target else ",readonly"
            cmd.extend(
                [
                    "--mount",
                    f"type=volume,source={volume},target={path},volume-nocopy{mode}",
                ]
            )
        return self.run(
            *cmd,
            "--entrypoint",
            "sh",
            self.image,
            "-ec",
            script,
            "logios",
            *args,
            data=data,
            binary=bool(target),
        )

    def backup(self):
        names = self.volumes()
        password = self.home / "restic.key"
        if not password.exists():
            self.job('test -z "$(ls -A /repository)"', data=b"")
            with password.open("x") as out:
                out.write(secrets.token_urlsafe(40) + "\n")
            self.job(PREAMBLE + "repo init >/dev/null", data=packet(self.home))
        # Verify the original password and source files before interrupting services.
        self.job(PREAMBLE + "repo cat config >/dev/null", data=packet(self.home))
        data = packet(self.home, True)
        with self.stopped(names) as running:
            info = describe(
                self.job(
                    PREAMBLE + BACKUP,
                    self.project,
                    "pending-" + secrets.token_hex(16),
                    *(PREFIX + k for k in names),
                    sources=names,
                    data=data,
                )
            )
            if info["volumes"] != names:
                raise RuntimeError("Incomplete stack snapshot.")
        info["resumed"] = sorted(running)
        if running and not self.wait_ready(running, info):
            info["warning"] = (
                "Backup saved. Check service status before using the stack."
            )
        return info

    def wait_ready(self, running, info):
        # Check only previously running services. Never probe external accounts.
        web = running.intersection(WEB)
        env = dict(self.env, COMPOSE_PROFILES=",".join(sorted(web)))
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            try:
                if "board" in running:
                    self.run(
                        *self.base,
                        "exec",
                        "-T",
                        "board",
                        "logios",
                        "backup",
                        str(info["latest"]),
                        str(len(info["volumes"])),
                        *sorted(running),
                    )
                if (
                    not web
                    or "down" not in app_health(self.base, env, self.root).values()
                ):
                    return True
            except (subprocess.SubprocessError, OSError):
                pass
            time.sleep(3)
        return False

    def latest(self, verify=False):
        # Recovery must also work if an original data volume has been lost.
        if (
            self.project + "_snapshots"
            not in self.run(
                "docker", "volume", "ls", "-q", "--filter", self.selector
            ).splitlines()
        ):
            raise RuntimeError("Missing project snapshot repository.")
        check = "repo check --read-data >/dev/null\n" if verify else ""
        return describe(
            self.job(PREAMBLE + check + LATEST, self.project, data=packet(self.home))
        )

    def restore(self, into):
        if not into or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,40}", into):
            raise RuntimeError("Use --into with a new instance name.")
        target = "logios-" + into
        home = Path.home() / ".config" / target
        selector = "label=" + LABEL + "project=" + target
        if (
            target == self.project
            or home.exists()
            or home.is_symlink()
            or self.run("docker", "ps", "-aq", "--filter", selector)
            or self.run("docker", "volume", "ls", "-q", "--filter", selector)
            or any(
                v.startswith(target + "_")
                for v in self.run("docker", "volume", "ls", "-q").splitlines()
            )
        ):
            raise RuntimeError("Restore requires a new, unused instance name.")
        info = self.latest()
        home.mkdir(mode=0o700, parents=True, exist_ok=False)
        nonce = secrets.token_hex(16)
        for k in info["volumes"]:
            volume = target + "_" + k
            self.run(
                "docker",
                "volume",
                "create",
                "--label",
                LABEL + "project=" + target,
                "--label",
                LABEL + "volume=" + k,
                "--label",
                "logios.restore=" + nonce,
                volume,
            )
            if (
                self.run(
                    "docker",
                    "volume",
                    "inspect",
                    "--format",
                    '{{index .Labels "logios.restore"}}',
                    volume,
                )
                != nonce
            ):
                raise RuntimeError("Restore target volume already exists.")
        data = self.job(
            PREAMBLE + RESTORE,
            info["snapshot"],
            data=packet(self.home),
            sources=info["volumes"],
            target=target,
        )
        files = restored_config(data, target)
        # Write the launch configuration last and never start recovered workflows.
        for name in sorted(files, key=lambda k: k == "stack.env"):
            (home / name).parent.mkdir(mode=0o700, exist_ok=True)
            with (home / name).open("xb") as out:
                out.write(files[name])
        return dict(
            **info,
            instance=into,
            next="Review ports and automations before starting the restored instance.",
        )


def snapshot(base, env, root, home, action, into):
    stack = Stack(base, env, root, home)
    if action == "backup":
        return stack.backup()
    if action == "restore":
        return stack.restore(into)
    return stack.latest(verify=True)
