"""Read-only inventory for an approved SSH target."""
import glob
import json
import os
import platform
import shutil
import subprocess
import sys
import time

# Leave time for SSH and the report, even if several optional tools hang.
deadline = time.monotonic() + 10


def run(*args):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        return ""
    try:
        return subprocess.check_output(args, timeout=min(remaining, 4), stderr=subprocess.DEVNULL,
                                       universal_newlines=True).strip()
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return ""


def read(path):
    try:
        with open(path) as file:
            return file.read().strip()
    except OSError:
        return ""


memory = {line.split(":")[0]: int(line.split()[1]) // 1024
          for line in read("/proc/meminfo").splitlines()
          if line.startswith(("MemTotal:", "MemAvailable:"))}
endpoint = "" if os.getenv("DOCKER_CONTEXT") else os.getenv("DOCKER_HOST", "")
endpoint = endpoint or run("docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
local = endpoint.startswith("unix://")
docker = run("docker", "info", "--format", "{{.ServerVersion}} {{.DockerRootDir}}") if local else ""
version, _, root = docker.partition(" ")
disk = root if root and os.access(root, os.X_OK) else "."
gpus = [run("lspci", "-s", os.path.basename(os.path.dirname(path)))
        or read(os.path.dirname(path) + "/vendor")
        for path in glob.glob("/sys/bus/pci/devices/*/class")
        if read(path).startswith("0x03")]
lid = bool(glob.glob("/proc/acpi/button/lid/*"))
policy = run("systemd-analyze", "cat-config", "systemd/logind.conf") if lid else ""
actions = [line.split("=", 1)[1] for line in policy.splitlines()
           if line.startswith("HandleLidSwitch=")]
# Start a fresh line even if a login script printed a prompt without a newline.
print()
print(json.dumps(dict(logiosInventory=1, linux=sys.platform == "linux", python=sys.version_info >= (3, 9),
    arch=platform.machine(), cores=os.cpu_count(), memory=memory.get("MemTotal"),
    available=memory.get("MemAvailable"), gpu=", ".join(gpus)[:120],
    disk=shutil.disk_usage(disk).free // (1024 ** 3), dockerDisk=disk != ".",
    docker=version[:24], compose=local and bool(run("docker", "compose", "version", "--short")),
    battery=bool(glob.glob("/sys/class/power_supply/BAT*")),
    lid=(actions[-1] if actions else "default") if lid else "")))
