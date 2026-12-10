#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: bash experiments/hyperframes/run.sh LANDSCAPE_DIR PORTRAIT_DIR" >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
landscape="$(cd "$1" && pwd -P)"
portrait="$(cd "$2" && pwd -P)"
cd "$root"
umask 077

# Setup lives outside the workspace dependency graph and uses a separate HOME.
# This reduces credential exposure but is not a filesystem/network sandbox.
# Only execute the reviewed benchmark, never arbitrary generated code.
tools="$(mktemp -d "${TMPDIR:-/tmp}/fp060-hyperframes-tools-XXXXXX")"
tools="$(cd "$tools" && pwd -P)"
case "$tools/" in
  "$root/"*) echo "Refusing tooling inside FramePilot" >&2; exit 1 ;;
esac
mkdir "$tools/home"
touch "$tools/npm-user.conf" "$tools/npm-global.conf"
printf '%s\n' '{"name":"framepilot-hyperframes-benchmark","version":"0.0.0","private":true}' \
  > "$tools/package.json"

clean_env() {
  env -i \
    HOME="$tools/home" \
    PATH="$PATH" \
    TMPDIR="${TMPDIR:-/tmp}" \
    USER="${USER:-framepilot}" \
    LOGNAME="${LOGNAME:-framepilot}" \
    CI=1 \
    "$@"
}

install_tools() {
  (
    cd "$tools"
    clean_env npm \
      --userconfig="$tools/npm-user.conf" \
      --globalconfig="$tools/npm-global.conf" \
      --registry=https://registry.npmjs.org/ \
      install --save-exact --no-audit --no-fund "$@"
  )
}

echo "Private tooling directory: $tools"
command -v node >/dev/null
command -v npm >/dev/null
command -v ffmpeg >/dev/null
command -v ffprobe >/dev/null
command -v python3 >/dev/null

if ! clean_env node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 19) ? 0 : 1)'; then
  echo "Installing private Node.js runtime; global Node is unchanged."
  install_tools node@22.22.2
  export PATH="$tools/node_modules/node/bin:$PATH"
fi

clean_env node --version
install_tools hyperframes@0.10.25 gsap@3.14.2

cli="$tools/node_modules/.bin/hyperframes"
(
  cd "$tools"
  clean_env "$cli" telemetry disable
  clean_env "$cli" browser ensure
)

echo "=== Local HyperFrames benchmark ==="
if [ "$(uname -s)" = "Darwin" ]; then
  clean_env caffeinate -i python3 experiments/hyperframes/benchmark.py \
    --landscape "$landscape" --portrait "$portrait" --tools "$tools"
else
  clean_env python3 experiments/hyperframes/benchmark.py \
    --landscape "$landscape" --portrait "$portrait" --tools "$tools"
fi
