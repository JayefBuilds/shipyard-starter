# Design

## State folder

`$SHIPYARD_HOME`, default `~/.shipyard`.

| Path | Content |
| --- | --- |
| `config.json` | `product`, `backend`, `autonomous`, `budgetCommand`, `worktreeRoot`, `notifyCommand`, `contextLine`, `patrol`, `commandTimeoutSeconds` |
| `seats.json` | Your copy of the seat table (agents and seat orders) |
| `islands.json` | `{ "<island>": { "path", "base", "build"?, "test"? } }` |
| `patrol.json` | The findings that were already notified |
| `prices.json` | Optional, written by you, for `meter` |
| `prepare/` | The output of the last build and test of `prepare` |
| `ships.jsonl` | The ledger, append only |
| `decisions.jsonl` | The decisions register, append only |
| `install.json` | The links that `install` made |
| `bin/shipyard` | A link that is first on the PATH of every agent |
| `ships/<ship>/` | `brief.md`, `sitrep.md`, crew briefs and SitReps, saved screens, `handoff/`, `spec-test.log` |
| `worktrees/<ship>/` | The ship worktree (unless `worktreeRoot` is set) |

## Names

- Island: 1 to 20 of `a-z 0-9 - _`.
- Ship: `<island>-<n>`. Numbers are not reused.
- Branch: `ship/<ship>`.
- Terminals: `<ship>-cap` and `<ship>-crew-<id>`, at most 32 characters.

## Ledger rows

Every row has `at`, `act`, `ship` and `island`.

| `act` | Other fields |
| --- | --- |
| `launch` | `islandPath`, `base`, `baseSha`, `branch`, `worktree`, `backend`, `agent`, `model`, `provider`, `sessionId`, `officer`, `testCommand`, `specTest` |
| `launch-failed` | `reason` (the ship is then ignored) |
| `crew` | `id`, `terminal`, `seat`, `agent`, `model`, `provider`, `sessionId`, `cwd`; `independent` (reviewer), `captainBuilt` |
| `handoff-asked` | `terminal`, `file` |
| `handoff` | `terminal`, `seat`, `cwd`, `file`, `agent`, `model`, `provider`, `sessionId` |
| `land` | `base`, `head` |
| `dock-refused` | `status`, `auto`, `reasons` |
| `dock` | `status`, `auto` |

Decision rows: `{ type: "open", id, ship, island, class, question, recommendation }` and
`{ type: "answer", id, answer }`.

## Terminal backend

`src/backend/` has one interface:

`start({ name, cwd, argv, env, detached })`, `send(name, text)`, `read(name, lines)`,
`alive(name)`, `kill(name)`, `list()`.

- `tmux`: one detached session for each terminal, on the socket `shipyard`
  (`SHIPYARD_TMUX_SOCKET` changes it). Attach with `tmux -L shipyard attach -t <name>`.
- `hc` (Herdr Core): `hc run --bg`. Attach with `hc attach <name>`.

`config.backend` is `auto` (hc if on PATH, else tmux), `hc` or `tmux`.
A ship keeps the backend that it was launched with.

## The command that agents use

Each agent gets `$SHIPYARD_HOME/bin` first on `PATH`, but its shell may read your profile again and
find another `shipyard`. So the first message names the link by its absolute path, and
`SHIPYARD_BIN` holds it.

## Seats

A reviewer skips providers that built on the ship. Builders are `builder` crew.
The captain counts as a builder when a crew command has `--captain-built`, or when the ship
branch has commits and no builder is in the ledger. If no other provider is installed,
the reviewer starts anyway and the row says `independent: false`.

## Dock gate

1. The SitRep passes the check, and Status is `done` or `partial`.
2. `partial` with Not done lines has a Decisions or Next line.
3. `ship/<ship>` is an ancestor of the base branch or of a remote branch.
4. The ship worktree, and any other worktree that crew used, is clean and its HEAD is saved.

Then: register decisions, end terminals (the captain last), `git worktree remove`,
`git branch -d`, write the `dock` row. Nothing is forced. If git keeps the branch or the
worktree, dock says so. A refusal writes a `dock-refused` row.

The check of remote branches uses what your clone already knows. Dock fetches nothing.

## Notify

`src/notify.mjs` runs one command of yours with the shell. It reads no output, waits at most 10
seconds and never fails the caller. This is all that is left of a phone bridge: the channel is yours.

## Patrol

One pass over the open ships, with no service and no model. A finding is a key of ship, kind and
terminal. The key stays in `patrol.json` once the message was delivered, and leaves when the finding
is gone. A lock folder stops two patrols from acting at once. Patrol reads screens with simple
patterns, so it can miss a question or see one that is not there.

## Context handoff

`src/context.mjs` reads the CLI's own files. A file that is missing or not understood gives no
reading. The handoff has two steps in two patrols: ask, then replace when the file has every
heading. Patrol does not type into a screen that looks like a question. Under `hc`, a captain with
live crew is replaced only after the crew ends, because the crew would end with it.
Not followed: a Claude session that continues in a new transcript file.

## Meter

Claude: the `usage` of each assistant message, once for each message id, with subagent files. Codex:
the last `total_token_usage`, with cached tokens taken out of input. Every start of a terminal is
counted, also after a handoff. A total cost is not shown when a session has no reading.

## Prepare

A fresh worktree shows what a new ship would see. The branch is kept only when it holds the
`AGENTS.md` commit. Nothing is forced: a worktree with changes stays. There is no registry of
projects beyond `islands.json`.

## Spec ships

The test command is stored in the ledger at launch, so an edit of the brief copy does not change
the gate. Dock runs it only after every other check passes. "Alone, without crew" is an instruction
to the captain, not a refusal in code.
