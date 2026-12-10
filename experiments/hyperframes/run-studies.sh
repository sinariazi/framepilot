#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: bash experiments/hyperframes/run-studies.sh EXTERNAL_TOOLS_DIR" >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
tools="$(cd "$1" && pwd -P)"
case "$tools/" in
  "$root/"*) echo "Refusing tools inside FramePilot" >&2; exit 1 ;;
esac
test -d "$tools/home"
test -x "$tools/node_modules/.bin/hyperframes"
cd "$root"
umask 077

assets="$(mktemp -d "$root/tmp/fp060-hyperframes-assets-XXXXXX")"
echo "Exporting existing FramePilot artwork: $assets"
FRAMEPILOT_HYPERFRAMES_ASSET_DIR="$assets" \
  pnpm exec vitest run packages/video/src/hyperframes-artwork.test.tsx

test -f "$assets/manifest.json"

# Reuse the qualified external toolchain instead of downloading it again.
# The workspace Node version is not changed.
if [ -x "$tools/node_modules/node/bin/node" ]; then
  export PATH="$tools/node_modules/node/bin:$PATH"
fi

runner=(python3 "$root/experiments/hyperframes/visual_studies.py" --tools "$tools" --assets "$assets")
if [ "$(uname -s)" = "Darwin" ]; then
  runner=(caffeinate -i "${runner[@]}")
fi
env -i \
  HOME="$tools/home" \
  PATH="$PATH" \
  TMPDIR="${TMPDIR:-/tmp}" \
  USER="${USER:-framepilot}" \
  LOGNAME="${LOGNAME:-framepilot}" \
  CI=1 \
  "${runner[@]}"
