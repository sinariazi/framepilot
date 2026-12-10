#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ] || [ "$#" -gt 5 ]; then
  echo "Usage: bash experiments/hyperframes/run-aws-plan-preview.sh EXTERNAL_TOOLS_DIR IMPORT_DIR [--narrated | --replay-short PROPOSAL_DIR | --replay-retained PROPOSAL_DIR PREVIEW_DIR | --pattern PATTERN_ID]" >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
tools="$(cd "$1" && pwd -P)"
source="$(cd "$2" && pwd -P)"
case "$tools/" in
  "$root/"*) echo "Refusing tools inside FramePilot" >&2; exit 1 ;;
esac
test -d "$tools/home"
test -x "$tools/node_modules/.bin/hyperframes"
if [ -x "$tools/node_modules/node/bin/node" ]; then
  export PATH="$tools/node_modules/node/bin:$PATH"
fi

script="aws_plan_preview.py"
extra=()
case "${3:-}" in
  "") test "$#" -eq 2 ;;
  --narrated) test "$#" -eq 3; script="aws_narrated_preview.py" ;;
  --replay-short) test "$#" -eq 4; script="replay_short_proposal.py"; extra=(--proposal-dir "$(cd "$4" && pwd -P)") ;;
  --replay-retained) test "$#" -eq 5; script="replay_short_proposal.py"; extra=(--proposal-dir "$(cd "$4" && pwd -P)" --reuse-preview "$(cd "$5" && pwd -P)") ;;
  --pattern) test "$#" -eq 4; script="architecture_patterns.py"; extra=(--pattern "$4") ;;
  *) echo "Unsupported preview mode" >&2; exit 2 ;;
esac
runner=(python3 "$root/experiments/hyperframes/$script" --tools "$tools" --import-dir "$source" --private-review-preview)
if [ "$#" -ge 4 ]; then
  runner+=("${extra[@]}")
fi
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
