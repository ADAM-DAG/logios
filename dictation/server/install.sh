#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ "$PWD" =~ ^/[a-zA-Z0-9_./-]+$ ]] || { echo "Use a simple checkout path without spaces"; exit 1; }
if [[ -f "$HOME/.config/systemd/user/logios-dictation.service" && "${1:-}" != --replace ]]; then
  echo "Existing service found. Review before rerunning with --replace."; exit 1
fi
test -r /usr/local/lib/ollama/cuda_v13/libcublas.so.13
bash fetch.sh
bash deps.sh
conf=$HOME/.config/logios-dictation
mkdir -p "$conf" "$HOME/.config/systemd/user"
(
  cd "$conf"
  host=$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
  ip=$(tailscale ip -4)
  test -s token || openssl rand -hex 32 > token
  if [[ ! -e server.key && ! -e server.crt ]]; then
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 365 \
      -keyout server.key -out server.crt -subj "/CN=$host" \
      -addext "subjectAltName=DNS:$host,IP:$ip" -addext 'extendedKeyUsage=serverAuth'
  fi
  openssl x509 -in server.crt -checkhost "$host" -checkend 0 -noout
  openssl x509 -in server.crt -outform DER -out server.der
  echo "https://$host:8446/v1/audio/transcriptions" > url
  chmod 600 token url server.{key,crt,der}
)
sed "s|@SERVER@|$PWD|" logios-dictation.service > "$HOME/.config/systemd/user/logios-dictation.service"
systemctl --user daemon-reload
systemctl --user enable logios-dictation
systemctl --user restart logios-dictation
