#!/bin/sh
set -eu
cd "$(dirname "$0")/Logios Files"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)' >/dev/null 2>&1 || ! command -v npm >/dev/null; then
  echo "Install Node.js 24 or newer with npm, then run sh start.sh again." >&2
  exit 1
fi
exec node start.mjs
