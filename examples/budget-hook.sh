#!/bin/sh
# Example budget command. Set it in config.json:
#   "budgetCommand": "sh /path/to/budget-hook.sh"
# A non-zero exit refuses the start, and the output is shown.
# Shipyard sets SHIPYARD_ACT (launch|crew|handoff), SHIPYARD_SEAT, SHIPYARD_AGENT and SHIPYARD_SHIP.
if [ -f "$HOME/.shipyard-stop" ]; then
  echo "Stopped: remove $HOME/.shipyard-stop to start agents again ($SHIPYARD_ACT $SHIPYARD_SEAT)."
  exit 1
fi
exit 0
