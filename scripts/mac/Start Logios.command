#!/bin/bash
set -eu
cd "$(dirname "$0")/Logios Files"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)' >/dev/null 2>&1 || ! command -v npm >/dev/null; then
  echo "Install Node.js 24 or newer from https://nodejs.org/ and reopen Start Logios.command."
  exit 1
fi
exec node start.mjs
