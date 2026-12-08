# Shipyard starter

Run coding agents (Claude Code, Codex, Gemini CLI) as a captain plus crew in persistent terminals.
Each ship works in its own git worktree and reports in a file (the SitRep) that code checks.
A ship closes only when its report passes and its work is saved.

**This is a starter to fork and own. Change it to fit you.** It will not track the author's
private system. It has no update mechanism, no version check and no migration notes.

## What this is not

The author's full system also has the parts below. **None of them are here.**

- A watch service, a phone bridge and a dashboard. Here: one notify command and `patrol`, which you schedule.
- A spec lane. In the full system it is a second runtime that builds, checks and reviews a scoped spec
  headless, with its own model router. It is not here. `launch --spec` is much smaller.
- Provider fail-over and usage routing.
- Outside eval and shadow builds.

## Requirements

- Linux or macOS.
- Node.js 22 or newer, git, and tmux 3.2 or newer (or Herdr Core).
- For real work: at least one of `claude`, `codex` or `gemini`, signed in.
- No npm packages.

## First run

This reaches one docked ship on a toy project. It needs no model and no API key:
a small script plays the captain. Replace `<repo-url>` with the address of your copy.

```sh
# first-run
git clone <repo-url> shipyard-starter
cd shipyard-starter
./install.sh
export PATH="$HOME/.local/bin:$PATH"
shipyard doctor

git init -b main ../toy-project
git -C ../toy-project config user.name "Toy User"
git -C ../toy-project config user.email "toy@example.com"
git -C ../toy-project commit --allow-empty -m "Start"

shipyard add ../toy-project --name toy
shipyard launch toy --brief examples/toy-brief.md --agent toy
shipyard wait toy-1 --timeout 120
shipyard ls --all
shipyard log
git -C ../toy-project log --oneline
```

You should see `toy-1  island=toy  state=docked`. Read the report in
`~/.shipyard/ships/toy-1/sitrep.md`, and the captain's screen with
`shipyard read toy-1-cap`.

`install.sh` links `shipyard` into `~/.local/bin` and makes `~/.shipyard`. It refuses, and writes
nothing, if either is in use by something else. It edits no shell file and starts no service.
Keep the clone: the link points into it. `shipyard uninstall` removes the link.

## With a real agent

```sh
shipyard add <your-project>
shipyard models
shipyard launch <island> --brief brief.md
shipyard read <ship>-cap --lines 100
```

- Write the brief with a `## Done when` list. See `roles/commodore.md`.
- A CLI may ask you to trust the new folder, or to approve a command. Attach to answer:
  `tmux -L shipyard attach -t <ship>-cap` (leave with Ctrl-b, then d), or `hc attach <ship>-cap`.
- `"autonomous": true` in `~/.shipyard/config.json` adds each CLI's skip-permission flag.
  **Risk: the agent then runs any command as you without asking, and can destroy or leak data.**
  **Use it only on a machine or container that you can afford to lose.**
- `"budgetCommand"` can refuse any start. See `examples/budget-hook.sh`.
- Edit `~/.shipyard/seats.json` to change which agent and model fill each seat.
  An entry with no `model` uses the CLI's own default.

## Optional parts

Each part is off until you use it. None installs a service. Shipyard itself makes no network call;
your own commands (notify, build, test) and the agents can. Settings go in `~/.shipyard/config.json`.

### Notify

`"notifyCommand"` is a shell command of yours. Shipyard runs it at dock, when a decision enters the
register, and from `patrol`. The message is on stdin and in `SHIPYARD_MESSAGE`. `SHIPYARD_EVENT`
(`dock`, `decision`, `patrol`) and `SHIPYARD_SHIP` are set too. After 10 seconds it is stopped.
A failure prints a warning and changes nothing else.

Paste one of these, with the path of your clone:

```json
"notifyCommand": "sh /path/to/shipyard-starter/examples/notify/desktop.sh"
"notifyCommand": "SHIPYARD_WEBHOOK_URL=https://example.com/hook sh /path/to/shipyard-starter/examples/notify/webhook.sh"
"notifyCommand": "sh /path/to/shipyard-starter/examples/notify/log.sh"
```

A message can hold a question from a SitRep or a line from a terminal screen. Send it only where
that is safe. Agents also run `dock`, so put what the command needs in the command itself, not in your shell.

### Patrol

`shipyard patrol` looks at every open ship once and prints what needs attention:

| Finding | Meaning |
| --- | --- |
| `captain-stopped` | The captain is not running, but crew is. |
| `sitrep-ready` | The SitRep passes the check, but the ship is not docked. |
| `waits-on-person` | A screen looks like a question. Change the list with `"patrol": { "promptPatterns": [] }`. |
| `old` | Launched more than `"patrol": { "maxAgeHours": 24 }` ago (or `--max-age`). |
| `context` | An agent is over its context line, or a handoff waits. |

Each finding is notified once, until it is gone and comes back. Patrol repairs nothing. Its one
action is the context handoff below. `--dry-run` only prints.

The installer installs no schedule. If you want one, add it yourself. With cron, put the folders of
`shipyard`, `node`, `tmux` and your agent CLI in `PATH`:

```
*/10 * * * * PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin shipyard patrol >>$HOME/.shipyard/patrol.log 2>&1
```

With launchd on macOS, save this as `~/Library/LaunchAgents/example.shipyard.patrol.plist`, put your
own paths in it, and load it with `launchctl load <file>`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>example.shipyard.patrol</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>-c</string><string>exec shipyard patrol</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/Users/you/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StartInterval</key><integer>600</integer>
  <key>StandardOutPath</key><string>/Users/you/.shipyard/patrol.log</string>
  <key>StandardErrorPath</key><string>/Users/you/.shipyard/patrol.log</string>
</dict></plist>
```

A replacement agent starts from the patrol's environment. Check once that your CLI can sign in there.

### Context size and handoff

`status <ship>` shows the context size of each `claude` and `codex` terminal. Every other agent
says `no context reading`.

- `claude`: Shipyard sets a session id and reads that transcript. If your `~/.shipyard/seats.json`
  is older, add `"sessionIdFlag": "--session-id"` to the `claude` agent.
- `codex`: Shipyard reads the rollout file that started in the same folder after the terminal. If more
  than one file fits (for example two `codex` agents in one worktree), there is no reading.

The handoff is off until you set a line in tokens, for example `"contextLine": { "claude": 150000 }`.
Then `patrol` asks an agent over its line to write a handoff file and stop. A later patrol, when the
file is complete, saves the old screen, ends the terminal and starts a fresh agent of the same seat
under the same name. That replacement is the only agent that patrol starts. Your `budgetCommand` can
refuse it (`SHIPYARD_ACT=handoff`). These files are formats of the CLIs and can change; then you see
`no context reading`.

### Meter

`shipyard meter [<ship>]` shows input, cache read, cache write and output tokens for each ship and
seat, from the same files. Shipyard ships no prices. To see cost, write `~/.shipyard/prices.json`
with your own numbers, in dollars for a million tokens, keyed `agent:model` or `agent`:

```
{ "claude:opus": { "input": <price>, "output": <price>, "cacheRead": <price>, "cacheWrite": <price> } }
```

With no matching row it says `cost not set`. Treat the result as an estimate, not a bill.

### Prepare a project

`shipyard add <path> --prepare`, or later `shipyard prepare <island>`, records the build and test
commands. Without `--build` or `--test` it guesses from the project files and says so. It runs both
once in a fresh worktree, so put an install step in the command if one is needed
(`--test "npm ci && npm test"`). If the project has no `AGENTS.md`, it commits a short one from
`templates/AGENTS.md` on the branch `shipyard/prepare` for you to merge. It never overwrites one and
never writes into your working tree. A later run deletes that branch if it is merged into the base,
and refuses if it is not. The time limit is `"commandTimeoutSeconds": 600`.
A captain is told the recorded test command.

### Spec ship

`shipyard launch <island> --spec <file>` is for one small, clear change. The file is the brief and
has a `## Test` section with one command on one line in a code fence. The captain is told to work
alone. `dock` runs that command in the worktree and refuses if it fails.

## Commands

Each command has `--help`. Exit 0: success. Exit 1: refused or failed. Exit 2: bad usage.

| Command | Does |
| --- | --- |
| `install`, `uninstall`, `doctor` | Set up, remove the link, check the machine |
| `add <path>`, `islands` | Register and list projects. Nothing is written into a project's working tree. |
| `prepare <island>` (or `add --prepare`) | Record and try the build and test commands |
| `launch <island> --brief <file>` (or `--spec`) | Start a ship |
| `crew <ship> <id> --brief <file>` | Start a crew member |
| `ls`, `status <ship>`, `log` | See ships and the ledger |
| `read`, `send`, `kill` | Work with one terminal |
| `wait <ship>` | One bounded wait |
| `sitrep template`, `sitrep check` | Write and check a report |
| `dock <ship>` | The gate that closes a ship |
| `land <ship>` | Fast-forward the base branch to the ship branch |
| `needs`, `decide <id> <answer>` | Decisions that wait for you |
| `patrol` | What needs attention, and the context handoff |
| `meter [<ship>]` | Tokens, and cost from your own prices |
| `models` | The seat table |

## Herdr Core (optional)

Herdr Core (`hc`) is a public, Apache-2.0 terminal runtime with agent status and an attach app.
Shipyard uses it when it is on PATH. tmux works without it.

```sh
curl -fsSL https://releases.herdr.dev/core/install.sh | sh
```

## More

`roles/` (the rules) · `docs/sitrep.md` · `docs/design.md` · `docs/privacy-scan.md`

## Licence

Licence: MIT. See [LICENSE](LICENSE). Made by JayefBuilds: [youtube.com/@jayefbuilds](https://www.youtube.com/@jayefbuilds).
