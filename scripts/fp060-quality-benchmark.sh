#!/usr/bin/env bash
# Historical FP-060 receipts only; the paid comparison is retired.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [ "$#" -ne 1 ] || [ "$1" != "--verify" ]; then
  printf '%s\n' 'Retired quality benchmark mode. Use --verify for offline historical readback.' >&2
  exit 2
fi
pnpm --filter @framepilot/worker exec tsx src/channel-quality-benchmark.ts --verify
