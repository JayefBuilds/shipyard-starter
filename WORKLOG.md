# Worklog

## Next Up / Open To-Dos

- One real first run from a fresh clone with a real captain and one crew member, to a docked ship.
- Check with real CLIs: the claude session id and transcript reading, the codex rollout fit, and that
  `send` submits the handoff message.
- Try the context handoff on the `hc` backend.
- Run CI once on a hosted runner: the Linux `first-run` job has not run yet.
- Run `scripts/first-run.sh --backend hc` in a container.

## Flaky test fix

- Flaky test: `notify: nothing without a command; a failure or a slow command does not block`.
  A command that ended before Node wrote its input gave EPIPE, and the warning then named EPIPE
  and not the exit code. `src/notify.mjs` now lets the exit status decide. A new test with a
  message larger than a pipe holds makes the case happen every time.
- The tests of the optional parts no longer pause 500 ms for an agent in tmux. They wait until
  the screen or the file shows the result. An agent that starts 1.5 s late failed 3 tests before.
- Checked on macOS: 3 of 24 loaded runs failed before; 60 of 60 passed after (two suites at once,
  30 busy processes).

## Licence holder and brand allowlist

- `LICENSE` holder is now JayefBuilds, the public brand. README links the YouTube channel.
- The scan reads `!word` lines in the terms file as allowed words. A personal term inside an
  allowed whole word is not a hit. The term alone, in a path or in a longer word still hits.
  Test: `an allowed word passes only as a whole word`.

## Licence

- MIT licence added: `LICENSE` (2026, "The shipyard-starter authors"), README Licence line, `license` in `package.json`.
- The repo stays private. Publishing is a separate decision.

## Round 2: review corrections

- `patrol.json` without a list of keys, and `prices.json` that is not an object, no longer crash.
- A codex rollout file is matched through symlinks, also after the worktree is removed.
- A handoff replacement forgets its context finding, so a new crossing is notified.
- `prepare` deletes a merged `shipyard/prepare` branch and goes on.
- First messages name the command by absolute path, also in `SHIPYARD_BIN`. In a real run a
  captain's shell found another program named `shipyard` first.

## Round 2: optional parts

- Notify hook with three examples, `patrol`, context size in `status`, context handoff, `meter`.
- `add --prepare` and `prepare`; `launch --spec`, with its test run by `dock`.
- Starting a terminal is now one function (`src/start.mjs`).
- The spec lane of the full system was not ported: it is a second runtime.
- Checked on macOS with fake transcripts and test agents. No real model ran.

## Review correction

- SitRep gate: `done` with `Verdict: changes` is refused.
- SitRep gate: a brief with a "Done when" list now requires `## Acceptance`, A1 to An.
- `doctor` no longer reads files of a foreign state folder.

## v1

- CLI: install, doctor, islands, launch, crew, terminals, wait, SitRep, dock, land, register, ledger.
- Backends: tmux and Herdr Core. Toy agent for a first run with no API key.
- Roles, docs, privacy scan (tree and history), pre-push hook, CI workflow.
- Checked on macOS: unit and end-to-end tests, and the README first run in a clean environment.
