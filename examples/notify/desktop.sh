#!/bin/sh
# A desktop notification. Set it in config.json:
#   "notifyCommand": "sh /path/to/examples/notify/desktop.sh"
# Shipyard sets SHIPYARD_MESSAGE, SHIPYARD_EVENT (dock|decision|patrol) and SHIPYARD_SHIP.
if command -v osascript >/dev/null 2>&1; then
  # The text goes in as an argument, so it is never read as script.
  exec osascript -e 'on run argv' \
    -e 'display notification (item 1 of argv) with title (item 2 of argv)' \
    -e 'end run' "$SHIPYARD_MESSAGE" "Shipyard: $SHIPYARD_EVENT"
fi
if command -v notify-send >/dev/null 2>&1; then
  exec notify-send -- "Shipyard: $SHIPYARD_EVENT" "$SHIPYARD_MESSAGE"
fi
echo "No osascript and no notify-send here." >&2
exit 1
