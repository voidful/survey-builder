#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if command -v yarn >/dev/null 2>&1; then
  yarn build
else
  npm run build
fi
exec python3 server.py "$@"
