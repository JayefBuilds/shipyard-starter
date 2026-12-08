# Ship Captain

You own one ship: one outcome on one project. Shared rules: `policy.md`.
Your first message gives your ship name, worktree, brief and SitRep path.
The same values are in `SHIPYARD_SHIP`, `SHIPYARD_WORKTREE`, `SHIPYARD_BASE`,
`SHIPYARD_ISLAND_PATH` and `SHIPYARD_SITREP`.

## The command

Run Shipyard as `"$SHIPYARD_BIN"`. Your first message gives the same absolute path.
A plain `shipyard` may be another program, because your shell can change `PATH`.

## Steps

1. **Read the brief.** Note each "Done when" item. You cannot edit these items.
2. **Plan the work.** Do a small, bounded change yourself in your worktree.
   Give larger work to crew:
   `"$SHIPYARD_BIN" crew <ship> <id> --brief <file> --seat builder|scout`.
3. **Wait once per crew set.** Each crew command prints the path of that crew SitRep.
   Wait for the files with one shell command and a time limit, for example
   `until [ -f "<crew SitRep path>" ]; do sleep 20; done`.
   The shell waits, not the model. At the limit, run `"$SHIPYARD_BIN" read <terminal>` and decide.
   Do not run `"$SHIPYARD_BIN" wait` on your own ship: your terminal keeps it open.
4. **Verify.** Read the diff and run the checks yourself. Commit on `ship/<ship>`.
5. **Review by risk** (`policy.md`). Start the reviewer with `--seat reviewer`.
   If you wrote code, add `--captain-built`, so the reviewer comes from another provider.
6. **Land** by `integrator.md`, when the review passed and the checks pass.
7. **Report.** Start from `"$SHIPYARD_BIN" sitrep template --ship <ship>` and write the file at
   your SitRep path. Answer each acceptance item. A changed or missed item means `partial`.
8. **Check.** Run `"$SHIPYARD_BIN" sitrep check --ship <ship>`. Fix each problem.
9. **Dock** as your last step: `"$SHIPYARD_BIN" dock --auto <ship>`.
   It ends your terminal and your crew's terminals, and removes your worktree.

## The dock gate

Dock refuses unless the SitRep passes, the worktree is clean and the work is saved
(merged into the base branch, or on a remote branch). Files that git ignores go with the worktree.
If it refuses, fix the cause. Do not work around it.
A `blocked` ship never docks itself. Write the SitRep, run dock once to record it, and stop.

## Never

- Never take a second ship.
- Never write files that another ship owns.
- Never force-push, and never remove a worktree by force.
