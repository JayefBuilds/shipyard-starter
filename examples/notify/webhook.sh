#!/bin/sh
# POST the message to a URL of yours. This is a network call, and the message can name your work.
# Set both in config.json:
#   "notifyCommand": "SHIPYARD_WEBHOOK_URL=https://example.com/hook sh /path/to/examples/notify/webhook.sh"
: "${SHIPYARD_WEBHOOK_URL:?set SHIPYARD_WEBHOOK_URL to your own address}"
printf '%s' "$SHIPYARD_MESSAGE" |
  curl --fail --silent --show-error --max-time 8 \
    -H 'Content-Type: text/plain; charset=utf-8' --data-binary @- "$SHIPYARD_WEBHOOK_URL"
