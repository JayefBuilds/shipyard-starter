// End to end, with real git and a private tmux server.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, hasTmux, report, sandbox } from './helpers.mjs';

const skip = hasTmux ? false : 'tmux is not installed';
const toyBrief = join(ROOT, 'examples', 'toy-brief.md');

test('add: writes nothing into the project and refuses duplicates', (t) => {
  const s = sandbox(t);
  const repo = s.repo('proj');
  s.ok('add', repo, '--name', 'app');
  assert.deepEqual(readdirSync(repo), ['.git']);
  assert.match(s.cli('add', s.repo('two'), '--name', 'app').out, /taken/);
  assert.match(s.cli('add', repo, '--name', 'again').out, /already registered/);
  assert.equal(s.cli('add', s.dir).code, 1);
  assert.match(s.ok('islands'), /app {2}main/);
});

test('the toy agent reaches a docked ship', { skip }, (t) => {
  const s = sandbox(t);
  s.idleState();
  const repo = s.repo('proj');
  s.ok('add', repo, '--name', 'toy');
  s.ok('launch', 'toy', '--brief', toyBrief, '--agent', 'toy');
  assert.match(s.ok('wait', 'toy-1', '--timeout', '60'), /docked \(done\)/);
  assert.match(s.ok('ls', '--all'), /toy-1 .*state=docked {2}live=none/);
  assert.match(readFileSync(join(repo, 'TOY.md'), 'utf8'), /toy-1/);
  assert.equal(s.git(repo, 'branch', '--list', 'ship/*'), '');
  assert.ok(!existsSync(join(s.state, 'worktrees', 'toy-1')));
  assert.deepEqual(s.ledger().map((r) => r.act), ['launch', 'land', 'dock']);
  assert.match(s.ok('read', 'toy-1-cap', '--lines', '200'), /SitRep is valid/);
  assert.match(s.ok('log', 'toy'), /dock {2}toy-1 {2}status=done auto=true/);
});

test('the dock gate, crew, land and the register', { skip }, (t) => {
  const s = sandbox(t);
  s.idleState();
  const repo = s.repo('proj');
  const brief = s.file('brief.md', '# Work\n');
  s.ok('add', repo, '--name', 'app');
  s.ok('launch', 'app', '--brief', brief, '--agent', 'idle');
  const tree = join(s.state, 'worktrees', 'app-1');
  const sitrep = join(s.state, 'ships', 'app-1', 'sitrep.md');
  const refused = (pattern) => {
    const r = s.cli('dock', 'app-1');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, pattern);
    assert.equal(s.ledger().at(-1).act, 'dock-refused');
  };

  assert.match(s.ok('ls'), /live=app-1-cap/);
  assert.equal(s.cli('read', 'someone-else').code, 1);
  assert.equal(s.cli('wait', 'app-1', '--timeout', '1').code, 1);
  refused(/no SitRep/);

  // Unmerged and uncommitted work.
  writeFileSync(join(tree, 'a.txt'), 'a\n');
  writeFileSync(sitrep, report());
  refused(/not clean/);
  s.git(tree, 'add', 'a.txt');
  s.git(tree, 'commit', '-q', '-m', 'Add a');
  refused(/not merged into main/);

  // The captain wrote the commit, so a reviewer must come from another provider.
  s.ok('crew', 'app-1', 'rev', '--brief', brief, '--seat', 'reviewer', '--agent', 'idle');
  assert.equal(s.ledger().at(-1).independent, false);
  s.ok('crew', 'app-1', 'rev2', '--brief', brief, '--seat', 'reviewer', '--agent', 'other');
  assert.equal(s.ledger().at(-1).independent, true);
  assert.match(s.cli('crew', 'app-1', 'rev', '--brief', brief, '--agent', 'idle').out, /already running/);
  assert.match(s.ok('status', 'app-1'), /app-1-crew-rev live/);

  writeFileSync(join(repo, 'dirty.txt'), 'x');
  assert.match(s.cli('land', 'app-1').out, /uncommitted/);
  s.git(repo, 'add', 'dirty.txt');
  s.git(repo, 'commit', '-q', '-m', 'Other work');
  assert.match(s.cli('land', 'app-1').out, /fast-forward is not possible/);
  s.git(tree, 'merge', '-q', '--no-edit', 'main');
  s.ok('land', 'app-1');

  writeFileSync(sitrep, report({ status: 'blocked', decisions: '- authority: Publish? — Recommendation: No.' }));
  refused(/blocked/);
  assert.match(s.ok('needs'), /d1 {2}\[authority\] app-1: Publish\?/);
  writeFileSync(sitrep, report({ status: 'partial', notDone: '- The rest.' }));
  refused(/Decisions and Next are both empty/);

  writeFileSync(sitrep, report({
    status: 'partial', notDone: '- The rest.',
    decisions: '- authority: Publish? — Recommendation: No.\n- taste: Blue? — Recommendation: Yes.',
  }));
  s.ok('dock', 'app-1');
  assert.match(s.ok('ls', '--all'), /state=docked {2}live=none/);
  assert.ok(!existsSync(tree));
  assert.equal(s.cli('dock', 'app-1').code, 1);
  assert.equal(s.ok('needs').match(/^d\d/gm).length, 2);
  s.ok('decide', 'd1', 'No,', 'wait');
  assert.doesNotMatch(s.ok('needs'), /Publish/);
  assert.equal(s.cli('decide', 'd1', 'again').code, 1);

  // Numbers are not reused.
  assert.match(s.ok('launch', 'app', '--brief', brief, '--agent', 'idle'), /Launched app-2/);
});

test('check --ship and dock require the acceptance lines of the brief', { skip }, (t) => {
  const s = sandbox(t);
  s.idleState();
  const brief = s.file('brief.md', '# Work\n\n## Done when\n- One\n- Two\n');
  s.ok('add', s.repo('proj'), '--name', 'app');
  s.ok('launch', 'app', '--brief', brief, '--agent', 'idle');
  const sitrep = join(s.state, 'ships', 'app-1', 'sitrep.md');

  writeFileSync(sitrep, report());
  assert.match(s.ok('sitrep', 'check', '--file', sitrep), /valid/);
  for (const args of [['sitrep', 'check', '--ship', 'app-1'], ['dock', 'app-1']]) {
    const r = s.cli(...args);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /A1 to A2/);
  }
  assert.match(s.ok('status', 'app-1'), /1 problem/);

  writeFileSync(sitrep, report().replace('## Decisions',
    '## Acceptance\n- A1 met — seen\n- A2 met — seen\n\n## Decisions'));
  s.ok('sitrep', 'check', '--ship', 'app-1');
  s.ok('dock', 'app-1');
});

test('work in a second crew worktree blocks the dock', { skip }, (t) => {
  const s = sandbox(t);
  s.idleState();
  const repo = s.repo('proj');
  const brief = s.file('brief.md', '# Work\n');
  s.ok('add', repo, '--name', 'app');
  s.ok('launch', 'app', '--brief', brief, '--agent', 'idle');
  const side = join(s.dir, 'side');
  s.git(repo, 'worktree', 'add', '-q', '-b', 'side', side);
  s.ok('crew', 'app-1', 'b', '--brief', brief, '--agent', 'idle', '--cwd', side);
  writeFileSync(join(side, 'b.txt'), 'b');
  writeFileSync(join(s.state, 'ships', 'app-1', 'sitrep.md'), report());
  assert.match(s.cli('dock', 'app-1').out, /side is not clean/);
});

test('send and read reach a live terminal', { skip }, async (t) => {
  const s = sandbox(t);
  s.idleState();
  s.ok('add', s.repo('proj'), '--name', 'app');
  s.ok('launch', 'app', '--brief', toyBrief, '--agent', 'echo');
  s.ok('send', 'app-1-cap', '--', '-n two words;');
  let screen = '';
  for (let i = 0; i < 50 && !screen.includes('got:-n two words;'); i += 1) {
    await new Promise((done) => setTimeout(done, 100));
    screen = s.ok('read', 'app-1-cap');
  }
  assert.match(screen, /got:-n two words;/);
  s.ok('kill', 'app-1-cap');
  assert.match(s.ok('wait', 'app-1', '--timeout', '10'), /ended, and it is not docked/);
});

test('the budget command can refuse a start, and then nothing is made', { skip }, (t) => {
  const s = sandbox(t, { config: { budgetCommand: 'echo "no money for $SHIPYARD_SEAT"; exit 3' } });
  s.idleState();
  const repo = s.repo('proj');
  s.ok('add', repo, '--name', 'app');
  const r = s.cli('launch', 'app', '--brief', toyBrief, '--agent', 'toy');
  assert.equal(r.code, 1);
  assert.match(r.out, /no money for captain/);
  assert.equal(s.git(repo, 'branch', '--list', 'ship/*'), '');
  assert.deepEqual(readdirSync(join(s.state, 'ships')), []);
});

test('doctor passes with git and a backend', { skip }, (t) => {
  const s = sandbox(t);
  s.idleState();
  assert.match(s.ok('doctor'), /backend: tmux will be used/);
  assert.match(s.ok('models'), /reviewer: claude:opus, codex, gemini:pro/);
});
