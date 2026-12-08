# Design

## State folder

`$SHIPYARD_HOME`, default `~/.shipyard`.

| Path | Content |
| --- | --- |
| `config.json` | `product`, `backend`, `autonomous`, `budgetCommand`, `worktreeRoot` |
| `seats.json` | Your copy of the seat table (agents and seat orders) |
| `islands.json` | `{ "<island>": { "path", "base" } }` |
| `ships.jsonl` | The ledger, append only |
| `decisions.jsonl` | The decisions register, append only |
| `install.json` | The links that `install` made |
| `bin/shipyard` | A link that is first on the PATH of every agent |
| `ships/<ship>/` | `brief.md`, `sitrep.md`, crew briefs and SitReps, saved screens |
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
| `launch` | `islandPath`, `base`, `baseSha`, `branch`, `worktree`, `backend`, `agent`, `provider`, `officer` |
| `launch-failed` | `reason` (the ship is then ignored) |
| `crew` | `id`, `terminal`, `seat`, `agent`, `provider`, `cwd`; `independent` (reviewer), `captainBuilt` |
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
