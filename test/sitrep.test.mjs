import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { briefItems, parseSitrep, template } from '../src/sitrep.mjs';
import { ROOT, report } from './helpers.mjs';

const problems = (text) => parseSitrep(text).problems.join('\n');

test('a complete report passes', () => {
  assert.deepEqual(parseSitrep(report()).problems, []);
});

test('the example in docs/sitrep.md passes', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'sitrep.md'), 'utf8');
  const example = /```markdown\n([\s\S]*?)\n```/.exec(doc)[1];
  const result = parseSitrep(example);
  assert.deepEqual(result.problems, []);
  assert.equal(result.decisions[0].class, 'taste');
});

test('an unfilled template fails, with acceptance items from the brief', () => {
  const brief = '# B\n\n## Done when\n- First thing\n- Second thing\n\n## Other\n- no\n';
  assert.deepEqual(briefItems(brief), ['First thing', 'Second thing']);
  const text = template('app-1', brief);
  assert.match(text, /- A2 <met\|not met> — <evidence for: Second thing>/);
  assert.match(problems(text), /Status must be one word/);
  assert.match(problems(text), /Acceptance line/);
  assert.match(problems(text), /Review:/);
});

test('missing, empty, disordered and unknown sections are named', () => {
  assert.match(problems(report().replace('## Next\n- None.', '')), /"## Next" is missing/);
  assert.match(problems(report().replace('- The change.\n', '')), /"## Done" is empty/);
  const swapped = report().replace('## Done', '## X').replace('## Not done', '## Done').replace('## X', '## Not done');
  assert.match(problems(swapped), /out of order/);
  assert.match(problems(`${report()}\n## Extra\n- x\n`), /not a SitRep section/);
});

test('status, review, verdict and decision lines are checked', () => {
  assert.match(problems(report({ status: 'finished' })), /one word/);
  assert.match(problems(report().replace('Review: none — test\n', '')), /Review:/);
  assert.match(problems(report().replace('Verdict: none', 'Verdict: fine')), /Verdict:/);
  assert.match(problems(report({ decisions: '- Which colour?' })), /Decisions line/);
  const good = parseSitrep(report({ decisions: '- authority: May I publish? — Recommendation: Not yet.' }));
  assert.deepEqual(good.problems, []);
  assert.equal(good.decisions[0].question, 'May I publish?');
});

test('"Verdict: changes" cannot be "done"', () => {
  const changes = (status) => report({ status }).replace('Verdict: none', 'Verdict: changes');
  assert.match(problems(changes('done')), /cannot be "done" with "Verdict: changes"/);
  assert.deepEqual(parseSitrep(changes('partial')).problems, []);
});

test('the items of a brief make "## Acceptance" required, one line each', () => {
  const withLines = (...lines) => report().replace('## Decisions', `## Acceptance\n${lines.join('\n')}\n\n## Decisions`);
  const check = (text) => parseSitrep(text, { items: 2 }).problems.join('\n');
  const need = /needs one line each, A1 to A2/;
  assert.match(check(report()), need);
  assert.match(check(withLines('- A1 met — seen')), need);
  assert.match(check(withLines('- A1 met — seen', '- A1 met — again')), need);
  assert.match(check(withLines('- A1 met — seen', '- A3 met — seen')), need);
  assert.equal(check(withLines('- A1 met — seen', '- A2 met — seen')), '');
  assert.deepEqual(parseSitrep(report()).problems, []);
});

test('a missed acceptance item cannot be "done"', () => {
  const withItem = (line, status) =>
    report({ status }).replace('## Decisions', `## Acceptance\n${line}\n\n## Decisions`);
  assert.deepEqual(parseSitrep(withItem('- A1 met — seen', 'done')).problems, []);
  assert.match(problems(withItem('- A1 not met — no time', 'done')), /cannot be "done"/);
  assert.match(problems(withItem('- A1 changed: use CSV — simpler', 'done')), /cannot be "done"/);
  assert.deepEqual(parseSitrep(withItem('- A1 changed: use CSV — simpler', 'partial')).problems, []);
  assert.match(problems(withItem('- A1 maybe', 'partial')), /Acceptance line/);
});
