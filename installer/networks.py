"""Recover a new Linux stack when Docker's default network pools are full."""

import ipaddress
import json
import os
import platform
import secrets
import subprocess

from . import NO_NETWORK_RANGE, compose_up


def free_ranges(routes, networks):
    # Include VPN policy tables and stopped Docker networks. Ignore only the
    # default route. A /24 leaves plenty of room for the optional services.
    used = []
    for row in routes:
        if row.get("dst", "default") not in ("default", "0.0.0.0/0"):
            used.append(ipaddress.ip_network(row["dst"], strict=False))
    for network in networks:
        for entry in network["IPAM"]["Config"] or []:
            if entry.get("Subnet"):
                used.append(ipaddress.ip_network(entry["Subnet"], strict=False))
    result = []
    for block in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"):
        pool = ipaddress.ip_network(block)
        if any(pool.subnet_of(net) for net in used if net.version == 4):
            continue
        for addr in range(int(pool.broadcast_address) - 255, int(pool.network_address) - 1, -256):
            subnet = ipaddress.ip_network((addr, 24))
            if not any(subnet.overlaps(net) for net in used if net.version == 4):
                result.append(str(subnet))
                if len(result) == 2:
                    return result
    return []


def available_ranges(project):
    if platform.system() != "Linux":
        return []

    def read(*args):
        return subprocess.check_output(args, timeout=15, text=True, stderr=subprocess.DEVNULL)

    try:
        routes = json.loads(read("ip", "-j", "-4", "route", "show", "table", "all"))
        ids = read("docker", "network", "ls", "-q").split()
        networks = json.loads(read("docker", "network", "inspect", *ids))
        if not routes or not networks or any(
            (net.get("Labels") or {}).get("com.docker.compose.project") == project
            for net in networks
        ):
            return []
        return free_ranges(routes, networks)
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        return []


def start_stack(base, env, settings):
    try:
        compose_up(base + ["up", "-d", "--build"], env)
        return
    except subprocess.CalledProcessError as error:
        if error.returncode != NO_NETWORK_RANGE or "LOGIOS_DEFAULT_SUBNET" in env:
            raise
        ranges = available_ranges(env.get("LOGIOS_PROJECT", "logios"))
        if not ranges:
            raise
    # Only the approved project changes. Persist both ranges under the same
    # installer lock so subsequent starts use the same Compose definition.
    private = dict(LOGIOS_DEFAULT_SUBNET=ranges[0], LOGIOS_APPS_SUBNET=ranges[1])
    tmp = settings.with_name("stack-" + secrets.token_hex(8) + ".tmp")
    with tmp.open("x") as stream:
        os.chmod(tmp, 0o600)
        stream.write(settings.read_text().rstrip("\n") + "\n")
        for key, value in private.items():
            print(key + "=" + value, file=stream)
    tmp.replace(settings)
    env.update(private)
    base.extend(["-f", "deploy/networks.compose.yaml"])
    compose_up(base + ["up", "-d", "--build"], env)
