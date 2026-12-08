#!/usr/bin/env bash
# The README first run, as a new user on a clean machine. Run it in a throwaway container:
#   docker run --rm -v "$PWD":/src:ro node:22-bookworm bash /src/scripts/first-run.sh [--backend hc]
# It installs packages and creates a user. Do not run it on your own machine.
set -euo pipefail

backend=tmux
if [ "${1:-}" = "--backend" ]; then backend="${2:?--backend needs tmux or hc}"; fi
[ -f /.dockerenv ] || { echo "first-run.sh runs only inside a container." >&2; exit 2; }

apt-get update -qq
apt-get install -y -qq git tmux curl >/dev/null
# The mounted source belongs to another user id.
git config --system --add safe.directory '*'
useradd --create-home --shell /bin/bash stranger

# Take the fenced block that starts with "# first-run" out of the README.
steps=/tmp/first-run-steps.sh
{
  echo 'set -euxo pipefail'
  echo 'cd "$HOME"'
  if [ "$backend" = hc ]; then
    echo 'curl -fsSL https://releases.herdr.dev/core/install.sh | sh'
    echo 'export PATH="$HOME/.local/bin:$PATH"'
  fi
  awk '/^```/ { if (on) exit; fence = 1; next } fence { fence = 0; if ($0 == "# first-run") on = 1 } on' /src/README.md |
    sed 's#<repo-url>#/src#g'
  echo 'shipyard ls --all | grep -E "^toy-1 .*state=docked"'
  echo 'echo "FIRST RUN: DOCKED"'
} >"$steps"
grep -q "shipyard launch" "$steps" || { echo "No first-run block in README.md." >&2; exit 1; }
chmod 644 "$steps"

su - stranger -c "bash $steps"
