# The SitRep

The SitRep is the report of a ship or a crew member. It is a file, and code checks it.

## Sections

Use `## ` headings in this order. Write `- None.` when a section has nothing.

| Section | Content |
| --- | --- |
| `Status` | One word: `done`, `partial` or `blocked`. |
| `Done` | What is finished. |
| `Not done` | What is not finished. |
| `Blocked by` | What stops the work. |
| `Evidence` | Commands and observed results, plus the two lines below. |
| `Acceptance` | One line for each "Done when" item of the brief. Optional if the brief has no list. |
| `Decisions` | Only items for the human. |
| `Choices` | Optional. Choices you made yourself. They do not go to the register. |
| `Next` | The next steps. |

## Rules that the check enforces

- Evidence has one line `Review: <who> — <verdict>` (or `Review: none — <reason>`).
- Evidence has one line `Verdict: approve`, `Verdict: changes` or `Verdict: none`.
- Each Decisions line is `- None.` or
  `- <taste|irreversible|authority>: <question> — Recommendation: <text>`.
- Each Acceptance line is `- A<n> met — …`, `- A<n> not met — …` or
  `- A<n> changed: <decision> — …`. With `not met` or `changed`, Status cannot be `done`.

- With `Verdict: changes`, Status cannot be `done`. Pass a re-review, or use `partial`.
- `check --ship` and `dock` read the brief of the ship. If it has a list under `## Done when`
  (or `## Acceptance`), `## Acceptance` must have one line for each item, `A1` to `A<n>`.
  `check --file` has no brief, so it does not require the section.

The dash in these lines is the long dash `—`.

```sh
shipyard sitrep template --ship app-1
shipyard sitrep check --ship app-1
shipyard sitrep check --file report.md
```

The check reads the form, not the truth. Review the evidence yourself.
Write in ASD-STE100 style: short sentences, active voice, one fact per sentence. Code does not check this.

## Example

```markdown
# SitRep: app-1

## Status
partial

## Done
- I added the export button.
- I merged ship/app-1 into main.

## Not done
- The export has no date filter.

## Blocked by
- None.

## Evidence
- `npm test` passed: 42 tests.
Review: codex reviewer — approve
Verdict: approve

## Acceptance
- A1 met — The button downloads a CSV file.
- A2 not met — The date filter needs a product choice.

## Decisions
- taste: Which date range is the default? — Recommendation: the last 30 days.

## Choices
- I used a comma as the separator.

## Next
- Add the date filter after the choice.
```
