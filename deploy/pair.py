"""Export CPU speech pairing data over an operator-controlled HTTPS endpoint."""
import base64
import json
import os
from pathlib import Path
import re
import ssl
import tempfile
import socket
import sys
from urllib.parse import urlsplit

if len(sys.argv) != 2:
    sys.exit("Usage: python3 deploy/pair.py https://your-private-host")
origin = sys.argv[1]
url = urlsplit(origin)
if (url.scheme != 'https' or not url.hostname or url.username is not None or url.password is not None
        or url.port == 0 or url.path or url.query or url.fragment or origin != "https://" + url.netloc):
    sys.exit("Provide an HTTPS origin without a trailing slash")
folder = Path(os.environ.get("LOGIOS_CONFIG", Path.home() / ".config/logios")).resolve()
if Path(__file__).resolve().parents[1] in (folder, *folder.parents):
    sys.exit("Keep pairing data outside the repository")
settings = folder / "stack.env"
if settings.is_symlink() or not settings.is_file() or settings.stat().st_mode & 0o077:
    sys.exit("Use a private stack.env with permissions 600")
env = dict(line.split("=", 1) for line in settings.read_text().splitlines() if "=" in line)
token = env.get("LOGIOS_SPEECH_KEY", "")
if not re.fullmatch("[a-f0-9]{64}", token):
    sys.exit("Missing or invalid speech key")
if origin != env.get("LOGIOS_ORIGIN") or "voice" not in env.get("COMPOSE_PROFILES", "").split(","):
    sys.exit("Enable voice and set the matching LOGIOS_ORIGIN in stack.env first")
out = folder / "voice"
out.mkdir(exist_ok=True, mode=0o700)
if out.is_symlink() or out.stat().st_mode & 0o077:
    sys.exit("Use a private voice directory with permissions 700")
names = ("url", "token", "server.der", "logios.pair.json")
if any((out / name).is_symlink() for name in names):
    sys.exit("A pairing file is a symlink")
with socket.create_connection((url.hostname, url.port or 443), timeout=10) as sock:
    with ssl.create_default_context().wrap_socket(sock, server_hostname=url.hostname) as tls:
        cert = tls.getpeercert(binary_form=True)

endpoint = origin + "/v1/audio/transcriptions"
payload = dict(url=endpoint, token=token, certificate=base64.b64encode(cert).decode("ascii"))
for name, data in zip(names, (endpoint.encode(), token.encode(), cert, json.dumps(payload).encode())):
    # Each replacement is a complete new owner-only file, even over an old export.
    with tempfile.NamedTemporaryFile(dir=out, prefix=".pair-", delete=False) as temp:
        temp.write(data)
    os.replace(temp.name, out / name)
print("Pairing files created in the private configuration directory under voice.")
