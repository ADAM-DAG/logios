"""One-time Logios helper. Run as the Linux account that will own the services."""
import base64
import hashlib
import hmac
import os
from pathlib import Path
import pwd
import re
import secrets
import shutil
import socket
import subprocess
import sys
import time

# Filled in by the Mac app. The SSH private key never leaves the Mac.
MAC, SECRET, PUBLIC, EXPIRES = __PAIRING__


def tag(message):
    return hmac.new(SECRET.encode(), message.encode(), hashlib.sha256).hexdigest()


def approve_ssh():
    if not shutil.which("sshd", path="/usr/sbin:/usr/bin"):
        if not shutil.which("apt-get"):
            sys.exit("Install OpenSSH Server for this distribution first.")
        if input("Install OpenSSH server with apt? [y/N] ").lower() != "y":
            sys.exit("Cancelled.")
        subprocess.run(["sudo", "apt-get", "update"], check=True)
        subprocess.run(["sudo", "apt-get", "install", "openssh-server"], check=True)
    with socket.socket() as test:
        if test.connect_ex(("127.0.0.1", 22)):
            if input("Start SSH on port 22 with systemd? [y/N] ").lower() != "y":
                sys.exit("Start SSH before pairing.")
            subprocess.run(["sudo", "systemctl", "enable", "--now", "ssh"], check=True)


def authorize():
    folder = Path.home() / ".ssh"
    folder.mkdir(mode=0o700, exist_ok=True)
    if folder.is_symlink() or folder.stat().st_mode & 0o022:
        sys.exit("Check the permissions on ~/.ssh before pairing.")
    path = folder / "authorized_keys"
    fd = os.open(path, os.O_APPEND | os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "a+b") as keys:
        keys.seek(0)
        if not any(line.strip() == PUBLIC.encode() for line in keys):
            keys.write(("\n" + PUBLIC + "\n").encode())


def main():
    if sys.platform != "linux" or os.geteuid() == 0:
        sys.exit("Run this on Linux as your regular user, without sudo.")
    if time.time() >= EXPIRES:
        sys.exit("Expired. Save a new helper in Logios.")
    user = pwd.getpwuid(os.getuid()).pw_name
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,62}", user):
        sys.exit("Use the existing SSH option for this account.")
    approve_ssh()
    host = Path("/etc/ssh/ssh_host_ed25519_key.pub").read_text().split()
    if host[0] != "ssh-ed25519":
        sys.exit("Use the existing SSH option for this host.")
    fingerprint = hashlib.sha256(base64.b64decode(PUBLIC.split()[1])).hexdigest()[:16]
    print("Match this Mac key ID in Logios:", fingerprint)
    print("Pairing gives this Mac persistent SSH access as", user)
    if input("Allow this key after code confirmation? [y/N] ").lower() != "y":
        sys.exit("Cancelled.")
    code = "%06d" % secrets.randbelow(1000000)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.connect((MAC, 43726))
        address = user + "@" + sock.getsockname()[0]
        body = address + " " + host[1]
        packet = (body + " " + tag(body + " " + code)).encode()
        print("Server:", address)
        print("Enter this code on your Mac:", code, flush=True)
        sock.settimeout(1)
        end = min(time.time() + 300, EXPIRES)
        while time.time() < end:
            try:
                sock.send(packet)
                if hmac.compare_digest(sock.recv(128), tag("accept " + body + " " + code).encode()):
                    authorize()
                    print("SSH key added. Keep this laptop awake and connected.")
                    return
            except (socket.timeout, ConnectionRefusedError):
                time.sleep(0.25)
    sys.exit("No confirmation. Check the network and run the helper again.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit("Pairing failed: " + str(error))
