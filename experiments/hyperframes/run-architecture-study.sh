#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: bash experiments/hyperframes/run-architecture-study.sh EXTERNAL_TOOLS_DIR" >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
tools="$(cd "$1" && pwd -P)"
case "$tools/" in
  "$root/"*) echo "Refusing tools inside FramePilot" >&2; exit 1 ;;
esac
test -d "$tools/home"
test -x "$tools/node_modules/.bin/hyperframes"
if [ -x "$tools/node_modules/node/bin/node" ]; then
  export PATH="$tools/node_modules/node/bin:$PATH"
fi

runner=(python3 "$root/experiments/hyperframes/architecture_study.py" --tools "$tools")
if [ "$(uname -s)" = "Darwin" ]; then
  runner=(caffeinate -i "${runner[@]}")
fi
cd "$tools"
umask 077
env -i \
  HOME="$tools/home" \
  PATH="$PATH" \
  TMPDIR="${TMPDIR:-/tmp}" \
  USER="${USER:-framepilot}" \
  LOGNAME="${LOGNAME:-framepilot}" \
  CI=1 \
  "${runner[@]}"
