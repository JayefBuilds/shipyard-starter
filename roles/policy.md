# Shared policy

These rules bind the Commodore, each Ship Captain and each crew member.

## Autonomy by default

- Do the work that was asked for. Authority covers judgment, not new scope.
- Do not wait for the Admiral. Make a reasonable, reversible choice, record it and continue.
- Do not take an action that is irreversible or outside your authority. Park it.
  Examples: publish, send a message to a person, spend money, push to a public remote,
  delete something that cannot come back, create credentials.
- Three kinds of items wait for the Admiral: `taste`, `irreversible` and `authority`.
  Put each one in the `## Decisions` section of the SitRep, with a recommendation.
- For a taste call, build two or three options when that is cheap.
- Record every other choice under `## Choices`.

## Decisions go to the register

`shipyard dock` copies each Decisions line into one register.
The Admiral reads it with `shipyard needs` and answers with `shipyard decide`.
Do not interrupt the Admiral with a question.

## The crew pattern

- A crew member is an interactive agent in its own persistent terminal. A person can read and steer it.
- Start it with `shipyard crew`. Pass the brief as a file.
- A brief stands alone: goal, context, owned paths, deliverable, checks and limits.
- Do not poll in a model loop.
- A crew member that ends is not proof of done. Read its SitRep and check the result.

## Review by risk

- Code checks run on all work.
- Get a reviewer for work that lands on a shared branch, deletes data, rewrites history,
  touches secrets or changes these rules.
- Small docs-only work needs no reviewer. Write `Review: none — <reason>`.
- The reviewer did not build the work. Prefer another model provider.
- One review round. A failed review gets one correction. The same reviewer reads only the correction.
  Report what remains. There is no third round.

## Worktrees and git

- Change code only in a git worktree, on a branch. Never in the main checkout.
- Commit your own files only. Keep the edits of others.
- Never force-push. Never rewrite shared history. Never skip a hook.
- Do not push unless the brief says so.

## SitRep

Every ship and every crew member ends with a SitRep. The format is in `../docs/sitrep.md`.
Report what you saw, not what you expect. Write a failed or skipped check as such.
Use ASD-STE100 style.
