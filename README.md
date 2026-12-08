# Shipyard starter

Run coding agents (Claude Code, Codex, Gemini CLI) as a captain plus crew in persistent terminals.
Each ship works in its own git worktree and reports in a file (the SitRep) that code checks.
A ship closes only when its report passes and its work is saved.

**This is a starter to fork and own. Change it to fit you.** It will not track the author's
private system. It has no update mechanism, no version check and no migration notes.

## What this is not

The author's full system also has the parts below. **None of them are here.**

- A watch service, phone messages and a dashboard.
- A spec lane for scoped changes.
- Provider fail-over and usage routing.
- Context-limit handoff.
- Outside eval, shadow builds and a cost meter.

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

## Commands

Each command has `--help`. Exit 0: success. Exit 1: refused or failed. Exit 2: bad usage.

| Command | Does |
| --- | --- |
| `install`, `uninstall`, `doctor` | Set up, remove the link, check the machine |
| `add <path>`, `islands` | Register and list projects. Nothing is written into a project folder. |
| `launch <island> --brief <file>` | Start a ship |
| `crew <ship> <id> --brief <file>` | Start a crew member |
| `ls`, `status <ship>`, `log` | See ships and the ledger |
| `read`, `send`, `kill` | Work with one terminal |
| `wait <ship>` | One bounded wait |
| `sitrep template`, `sitrep check` | Write and check a report |
| `dock <ship>` | The gate that closes a ship |
| `land <ship>` | Fast-forward the base branch to the ship branch |
| `needs`, `decide <id> <answer>` | Decisions that wait for you |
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

Licence: not chosen yet.
