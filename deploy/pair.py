"""Export CPU speech pairing data over an operator-controlled HTTPS endpoint."""
import base64
import json
import os
from pathlib import Path
import ssl
import socket
import sys
from urllib.parse import urlsplit

if len(sys.argv) != 2:
    sys.exit("Usage: python3 deploy/pair.py https://your-private-host")
origin = sys.argv[1]
url = urlsplit(origin)
if url.scheme != 'https' or not url.hostname or url.username or url.password or url.path or url.query or url.fragment:
    sys.exit("Provide an HTTPS origin without a trailing slash")
folder = Path(os.environ.get("LOGIOS_CONFIG", Path.home() / ".config/logios")).resolve()
if Path(__file__).resolve().parents[1] in (folder, *folder.parents):
    sys.exit("Keep pairing data outside the repository")
env = dict(line.split("=", 1) for line in (folder / "stack.env").read_text().splitlines() if "=" in line)
if origin != env.get("LOGIOS_ORIGIN") or "voice" not in env["COMPOSE_PROFILES"].split(","):
    sys.exit("Enable voice and set the matching LOGIOS_ORIGIN in stack.env first")
with socket.create_connection((url.hostname, url.port or 443), timeout=10) as sock:
    with ssl.create_default_context().wrap_socket(sock, server_hostname=url.hostname) as tls:
        cert = tls.getpeercert(binary_form=True)
os.umask(0o077)
out = folder / "voice"
out.mkdir(exist_ok=True, mode=0o700)
endpoint = origin + "/v1/audio/transcriptions"
for name, data in {"url": endpoint.encode(), "token": env["LOGIOS_SPEECH_KEY"].encode(), "server.der": cert}.items():
    (out / name).write_bytes(data)
(out / "logios.pair.json").write_text(json.dumps(dict(url=endpoint, token=env["LOGIOS_SPEECH_KEY"], certificate=base64.b64encode(cert).decode())))
print("Pairing files created in the private configuration directory under voice.")
