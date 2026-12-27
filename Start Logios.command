#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3,9))' >/dev/null 2>&1; then
  echo "Install Python 3 from https://www.python.org/downloads/ and reopen this file."
  read -r
  exit 1
fi
exec python3 logios.py
