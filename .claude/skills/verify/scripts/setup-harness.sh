#!/bin/sh
set -eu
root="${VERIFY_TOOLS:-${TMPDIR:-/tmp}/mako-verify-tools}"
mkdir -p "$root"
if [ ! -d "$root/node_modules/playwright-core" ]; then
  npm install --prefix "$root" --silent --no-audit --no-fund playwright-core@1.65.1
fi
echo "$root"
