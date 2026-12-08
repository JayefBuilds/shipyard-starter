#!/bin/sh
# Append each message to a file. Set it in config.json:
#   "notifyCommand": "sh /path/to/examples/notify/log.sh"
log="${SHIPYARD_NOTIFY_LOG:-$HOME/.shipyard/notify.log}"
printf '%s  %s  %s  %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$SHIPYARD_EVENT" "$SHIPYARD_SHIP" "$SHIPYARD_MESSAGE" >>"$log"
