#!/usr/bin/env bash
# Install or reuse the pinned local renderer in a durable external directory.
# No rendering, model generation, Docker changes or credential-bearing npm config.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: bash experiments/hyperframes/prepare-tools.sh EXTERNAL_TOOLS_DIR" >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
umask 077
# Check the canonical parent before creating the destination.
parent="$(dirname "$1")"
mkdir -p "$parent"
parent="$(cd "$parent" && pwd -P)"
tools="$parent/$(basename "$1")"
if [ -L "$tools" ]; then
  echo "Refusing linked tooling directory" >&2
  exit 1
fi
case "$tools/" in
  "$root/"*) echo "Refusing tooling inside FramePilot" >&2; exit 1 ;;
esac
mkdir -p "$tools"
tools="$(cd "$tools" && pwd -P)"
case "$tools/" in
  "$root/"*) echo "Refusing tooling inside FramePilot" >&2; exit 1 ;;
esac

for executable in node npm ffmpeg ffprobe python3; do
  command -v "$executable" >/dev/null
done

mkdir -p "$tools/home"
cd "$tools"

if [ ! -f package.json ]; then
  printf '%s\n' '{"name":"framepilot-private-hyperframes","version":"0.0.0","private":true}' > package.json
fi

# Use empty private config files instead of the owner's npm credentials.
: > npm-user.conf
: > npm-global.conf

clean_env() {
  env -i HOME="$tools/home" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" \
    USER="${USER:-framepilot}" LOGNAME="${LOGNAME:-framepilot}" CI=1 "$@"
}

install_tools() {
  clean_env npm \
    --userconfig="$tools/npm-user.conf" \
    --globalconfig="$tools/npm-global.conf" \
    --registry=https://registry.npmjs.org/ \
    install --save-exact --no-audit --no-fund "$@"
}

if [ -x "$tools/node_modules/node/bin/node" ]; then
  export PATH="$tools/node_modules/node/bin:$PATH"
fi

if ! clean_env node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 19) ? 0 : 1)'; then
  install_tools node@22.22.2
  export PATH="$tools/node_modules/node/bin:$PATH"
fi

if ! clean_env node -e 'for (const [name, version] of Object.entries({hyperframes:"0.10.25",gsap:"3.14.2"})) { if (require("./node_modules/"+name+"/package.json").version !== version) process.exit(1); }' 2>/dev/null \
  || [ ! -x "$tools/node_modules/.bin/hyperframes" ]; then
  install_tools hyperframes@0.10.25 gsap@3.14.2
fi

clean_env node -e 'for (const [name, version] of Object.entries({hyperframes:"0.10.25",gsap:"3.14.2"})) { if (require("./node_modules/"+name+"/package.json").version !== version) process.exit(1); }'
cli="$tools/node_modules/.bin/hyperframes"
test -x "$cli"
clean_env "$cli" telemetry disable
clean_env "$cli" browser ensure

echo "Persistent tooling directory: $tools"
