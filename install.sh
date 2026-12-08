#!/bin/sh
command -v node >/dev/null 2>&1 || { echo "Node.js 22 or newer is required." >&2; exit 1; }
exec node "$(dirname "$0")/bin/shipyard.mjs" install "$@"
