"""Test the signed helper from the ZIP against an isolated, private HTTPS endpoint."""
import http.server
import json
import os
from pathlib import Path
import ssl
import subprocess
import sys
import threading

client, home = map(Path, sys.argv[1:])
home.mkdir(mode=0o700)
pair = home / "Library/Application Support/Logios Dictation"
pair.mkdir(parents=True)
(pair / "token").write_text("fixture")
requests = []


class Gateway(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, body):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        requests.append(self.path)
        assert self.path == "/health" and "Authorization" not in self.headers
        self.reply({"status": "ok"})

    def do_POST(self):
        requests.append(self.path)
        assert self.path == "/v1/audio/transcriptions"
        assert self.headers["Authorization"] == "Bearer fixture"
        body = self.rfile.read(int(self.headers["Content-Length"]))
        assert b'name="model"\r\n\r\n2b\r\n' in body and b"test-audio" in body
        self.reply({"text": "Test passed."})


def certificate(name):
    config = home / "cert.conf"
    config.write_text(
        "[req]\ndistinguished_name=dn\nx509_extensions=ext\n"
        "[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n"
    )
    pem = home / (name + ".pem")
    subprocess.run(
        ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
         "-config", config, "-subj", "/CN=localhost", "-keyout", home / (name + ".key"),
         "-out", pem], check=True, stderr=subprocess.DEVNULL,
    )
    return ssl.PEM_cert_to_DER_cert(pem.read_text())


def run(action, **extra):
    out = subprocess.run(
        [client, action, "en", "verbatim", "2b"], check=True, timeout=15,
        env={"HOME": str(home), "CFFIXED_USER_HOME": str(home), **extra},
        input=b"" if action == "health" else b"test-audio", capture_output=True,
    )
    return json.loads(out.stdout)


pin = certificate("server")
other = certificate("other")
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(home / "server.pem", home / "server.key")
with http.server.HTTPServer(("127.0.0.1", 0), Gateway) as server:
    server.socket = context.wrap_socket(server.socket, server_side=True)
    (pair / "url").write_text(f"https://127.0.0.1:{server.server_port}/v1/audio/transcriptions")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        (pair / "server.der").write_bytes(pin)
        assert run("health") == {"text": "ok"}
        assert run("final") == run("preview") == {"text": "Test passed."}
        assert "error" in run("final", LOGIOS_SPEECH_PAIR="different-at-record-time")
        assert "error" in run("preview", LOGIOS_SPEECH_PAIR="different-at-record-time")
        (pair / "server.der").write_bytes(other)
        assert "error" in run("health") and "error" in run("final")
        assert requests == ["/health", "/v1/audio/transcriptions", "/v1/audio/transcriptions"]
    finally:
        server.shutdown()
print("Bundled speech client checked status and 2B requests, and refused a wrong pin before upload.")
