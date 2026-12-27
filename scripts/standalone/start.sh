#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/Logios Files"
if [ ! -x ./logios ]; then
  chmod u+x ./logios
fi
exec ./logios
