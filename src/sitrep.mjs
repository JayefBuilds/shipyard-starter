// The SitRep contract: a template, and a check that code can run.

export const REQUIRED = ['Status', 'Done', 'Not done', 'Blocked by', 'Evidence', 'Decisions', 'Next'];
const ORDER = ['Status', 'Done', 'Not done', 'Blocked by', 'Evidence', 'Acceptance', 'Decisions', 'Choices', 'Next'];
export const CLASSES = ['taste', 'irreversible', 'authority'];
const DECISION = new RegExp(`^- (${CLASSES.join('|')}): (.+?) — Recommendation: (.+)$`);
const ACCEPTANCE = /^- A\d+ (met|not met|changed: [^—<>]+?) — (?!<)\S.*$/;
const PLACEHOLDERS = ['<what you did>', '<command and observed result>'];

/** Split on "## " headings. Fenced code blocks hide headings. */
export function sections(text) {
  const list = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = !fenced && /^## (.+?)\s*$/.exec(line);
    if (heading) list.push({ name: heading[1], lines: [] });
    else if (list.length && line.trim()) list.at(-1).lines.push(line.trimEnd());
  }
  return list;
}

export const isNone = (lines) => lines.every((l) => /^(- )?None\.?$/i.test(l.trim()));

/** `items` is the number of acceptance items in the brief of the ship (0: none asked). */
export function parseSitrep(text, { items = 0 } = {}) {
  const list = sections(text);
  const get = (name) => list.find((s) => s.name === name)?.lines ?? [];
  const problems = [];
  const names = list.map((s) => s.name);

  for (const name of REQUIRED) {
    if (!names.includes(name)) problems.push(`The section "## ${name}" is missing.`);
    else if (get(name).length === 0) problems.push(`"## ${name}" is empty. Write "- None." if there is nothing.`);
  }
  for (const name of names) {
    if (!ORDER.includes(name)) problems.push(`"## ${name}" is not a SitRep section.`);
    if (names.indexOf(name) !== names.lastIndexOf(name)) problems.push(`"## ${name}" appears twice.`);
  }
  const known = names.filter((n) => ORDER.includes(n));
  if (known.some((n, i) => i > 0 && ORDER.indexOf(n) < ORDER.indexOf(known[i - 1]))) {
    problems.push(`The sections are out of order. Use: ${ORDER.join(', ')}.`);
  }

  const statusLines = get('Status').map((l) => l.trim());
  const status = statusLines.length === 1 && /^(done|partial|blocked)$/.test(statusLines[0]) ? statusLines[0] : null;
  if (!status && statusLines.length) problems.push('Status must be one word: done, partial or blocked.');

  const evidence = get('Evidence').map((l) => l.trim().replace(/^- /, ''));
  const reviews = evidence.filter((l) => l.startsWith('Review:'));
  const verdicts = evidence.filter((l) => l.startsWith('Verdict:'));
  if (reviews.length !== 1 || !/^Review: (?!<who>)\S.* — (?!<verdict>)\S.*$/.test(reviews[0])) {
    problems.push('Evidence needs one line "Review: <who> — <verdict>" (or "Review: none — <reason>").');
  }
  if (verdicts.length !== 1 || !/^Verdict: (approve|changes|none)$/.test(verdicts[0])) {
    problems.push('Evidence needs one line "Verdict: approve", "Verdict: changes" or "Verdict: none".');
  }

  if (status === 'done' && verdicts.includes('Verdict: changes')) {
    problems.push('Status cannot be "done" with "Verdict: changes": pass a re-review, or use "partial".');
  }

  for (const placeholder of PLACEHOLDERS) {
    if (text.includes(placeholder)) problems.push(`Replace the template text "${placeholder}".`);
  }

  const decisions = [];
  for (const line of get('Decisions')) {
    if (line === '- None.') continue;
    const m = DECISION.exec(line);
    if (m) decisions.push({ class: m[1], question: m[2], recommendation: m[3] });
    else problems.push(`Decisions line is not "- None." or "- <${CLASSES.join('|')}>: <question> — Recommendation: <text>": ${line}`);
  }

  if (names.includes('Acceptance')) {
    if (get('Acceptance').length === 0) problems.push('"## Acceptance" is empty.');
    for (const line of get('Acceptance')) {
      const m = ACCEPTANCE.exec(line);
      if (!m) {
        problems.push(`Acceptance line is not "- A<n> met|not met|changed: <decision> — <text>": ${line}`);
      } else if (m[1] !== 'met' && status === 'done') {
        problems.push(`Status cannot be "done" with an item that is "${m[1]}": use "partial".`);
      }
    }
  }

  if (items > 0) {
    const ids = get('Acceptance').map((l) => /^- (A\d+) /.exec(l)?.[1]).filter(Boolean);
    const wanted = Array.from({ length: items }, (_, i) => `A${i + 1}`);
    if (ids.length !== items || wanted.some((id) => !ids.includes(id))) {
      problems.push(`The brief has ${items} acceptance item(s): "## Acceptance" needs one line each, A1 to A${items}.`);
    }
  }

  return { status, decisions, notDone: get('Not done'), next: get('Next'), problems };
}

/** The list items under "## Done when" or "## Acceptance" in a brief. */
export function briefItems(brief) {
  const section = sections(brief).find((s) => /^(done when|acceptance)\b/i.test(s.name));
  return (section?.lines ?? [])
    .map((l) => /^(?:[-*]|\d+[.)])\s+(?:\[[ x]\]\s+)?(.+)$/.exec(l)?.[1])
    .filter(Boolean);
}

export function template(ship, brief = '') {
  const items = briefItems(brief);
  const acceptance = items.length
    ? `## Acceptance\n${items.map((item, i) => `- A${i + 1} <met|not met> — <evidence for: ${item}>`).join('\n')}\n\n`
    : '';
  return `# SitRep: ${ship}

## Status
<done|partial|blocked>

## Done
- <what you did>

## Not done
- None.

## Blocked by
- None.

## Evidence
- <command and observed result>
Review: <who> — <verdict>
Verdict: <approve|changes|none>

${acceptance}## Decisions
- None.

## Next
- None.
`;
}
