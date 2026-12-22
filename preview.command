#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
export PORT="${PORT:-8787}"
export HOST=127.0.0.1
export LOGIOS_HOME="${LOGIOS_HOME:-$HOME/.local/share/logios-preview}"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0])<24?1:0)'; then
  echo "Install Node.js 24 or newer to preview Logios."
  exit 1
fi
npm ci --no-fund --no-audit
npm run build
node server/index.mjs &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..50}; do
  kill -0 "$pid" || exit 1
  if curl --silent --fail "http://127.0.0.1:$PORT/api/health" >/dev/null && node server/key.mjs check 2>/dev/null; then
    echo "Open http://127.0.0.1:$PORT and paste the access key below. Keep this terminal private."
    node server/key.mjs key
    echo "Press Control-C to stop."
    wait "$pid"
    exit
  fi
  sleep .25
done
echo "Preview could not start."
exit 1
