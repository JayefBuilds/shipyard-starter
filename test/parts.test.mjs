// The optional parts: notify, patrol, context handoff, meter, prepare and spec ships.
// Fake transcripts and the idle and echo agents. No model runs.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readUsage } from '../src/context.mjs';
import { notify } from '../src/notify.mjs';
import { ROOT, hasTmux, report, sandbox, waitFor } from './helpers.mjs';

const skip = hasTmux ? false : 'tmux is not installed';
const jsonl = (rows) => rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';

/** A sandbox with one project, a notify command that logs, and fake transcript folders. */
function setup(t, config = {}) {
  const log = 'printf "%s|%s|%s\\n" "$SHIPYARD_EVENT" "$SHIPYARD_SHIP" "$SHIPYARD_MESSAGE" >>"$SHIPYARD_HOME/notify.log"; cat >>"$SHIPYARD_HOME/stdin.log"';
  const s = sandbox(t, { config: { notifyCommand: log, ...config } });
  s.env.SHIPYARD_CLAUDE_PROJECTS = join(s.dir, 'claude');
  s.env.SHIPYARD_CODEX_SESSIONS = join(s.dir, 'codex');
  s.idleState();
  const seats = JSON.parse(readFileSync(join(s.state, 'seats.json'), 'utf8'));
  // Stand-ins that wait, under the two names that can be read.
  const wait = ['node', '-e', 'setInterval(() => {}, 1000)', '--'];
  seats.agents.claude = { ...seats.agents.claude, command: wait, leanArgs: [] };
  seats.agents.codex = { ...seats.agents.codex, command: wait };
  writeFileSync(join(s.state, 'seats.json'), JSON.stringify(seats));
  const project = s.repo('proj');
  s.ok('add', project, '--name', 'app');
  const brief = s.file('brief.md', '# Work\n');
  const state = (...p) => join(s.state, ...p);
  const notes = () => (existsSync(state('notify.log')) ? readFileSync(state('notify.log'), 'utf8').trim().split('\n') : []);
  const launch = (agent, ...more) => s.ok('launch', 'app', '--brief', brief, '--agent', agent, ...more);
  const row = (act) => s.ledger().findLast((r) => r.act === act);
  const transcript = (sessionId, rows) => {
    mkdirSync(join(s.dir, 'claude', 'some-project'), { recursive: true });
    writeFileSync(join(s.dir, 'claude', 'some-project', `${sessionId}.jsonl`), jsonl(rows));
  };
  const rollout = (name, cwd, rows, at = new Date(Date.now() + 1000)) => {
    const dir = join(s.dir, 'codex', ...at.toISOString().slice(0, 10).split('-'));
    mkdirSync(dir, { recursive: true });
    const meta = { type: 'session_meta', payload: { cwd, timestamp: at.toISOString() } };
    writeFileSync(join(dir, `rollout-${name}.jsonl`), jsonl([meta, ...rows]));
  };
  // Joined, because tmux wraps long lines.
  const screen = (terminal, ready) =>
    waitFor(() => s.ok('read', terminal, '--lines', '200').replaceAll('\n', ''), ready);
  const written = (name) =>
    waitFor(() => (existsSync(state(name)) ? readFileSync(state(name), 'utf8') : ''), Boolean);
  return { ...s, project, brief, state, notes, launch, row, transcript, rollout, screen, written };
}

const answer = (id, usage) => ({ type: 'assistant', message: { id, usage } });
const usage = (input, read, write, output) => ({
  input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output,
});
const counts = (last, input, cached, output) => ({
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: {
      last_token_usage: { input_tokens: last },
      total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
    },
  },
});

test('notify: nothing without a command; a failure or a slow command does not block', (t) => {
  const s = sandbox(t);
  const warnings = [];
  t.mock.method(process.stderr, 'write', (text) => warnings.push(text));
  assert.equal(notify('dock', 'a-1', 'hello', { command: '' }), false);
  assert.equal(notify('dock', 'a-1', 'hello', { command: 'true' }), true);
  assert.equal(notify('dock', 'a-1', 'hello', { command: 'exit 3' }), false);
  const start = Date.now();
  assert.equal(notify('dock', 'a-1', 'hello', { command: 'sleep 5; true', timeout: 200 }), false);
  assert.ok(Date.now() - start < 3000);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /exit 3/);
  assert.match(warnings[1], /too long/);
  const out = join(s.dir, 'out');
  notify('dock', 'a-1', 'two\nlines', { command: `cat >'${out}'` });
  assert.equal(readFileSync(out, 'utf8'), 'two\nlines\n');
});

test('notify: a command that ends before it reads its input is judged by its exit', (t) => {
  const warnings = [];
  t.mock.method(process.stderr, 'write', (text) => warnings.push(text));
  // More than a pipe holds, so the write always breaks. A short message breaks it only sometimes.
  const long = 'x'.repeat(100_000);
  assert.equal(notify('dock', 'a-1', long, { command: 'true' }), true);
  assert.equal(notify('dock', 'a-1', long, { command: 'exit 3' }), false);
  assert.deepEqual(warnings, ['warning: the notify command failed (exit 3).\n']);
});

test('notify at dock and on a decision, also for a blocked ship', { skip }, (t) => {
  const s = setup(t);
  s.launch('idle');
  const sitrep = s.state('ships', 'app-1', 'sitrep.md');
  writeFileSync(sitrep, report({ status: 'blocked', decisions: '- authority: Publish? — Recommendation: No.' }));
  assert.equal(s.cli('dock', 'app-1').code, 1);
  assert.match(s.notes()[0], /^decision\|app-1\|app-1 asks \(d1, authority\): Publish\?/);
  writeFileSync(sitrep, report());
  s.ok('dock', 'app-1');
  assert.match(s.notes()[1], /^dock\|app-1\|app-1 is docked \(done\)/);
  assert.equal(s.notes().length, 2);
  assert.match(readFileSync(s.state('stdin.log'), 'utf8'), /app-1 is docked/);
});

test('a failing notify command does not stop the dock', { skip }, (t) => {
  const s = setup(t, { notifyCommand: 'exit 7' });
  s.launch('idle');
  writeFileSync(s.state('ships', 'app-1', 'sitrep.md'), report());
  assert.match(s.ok('dock', 'app-1'), /Docked app-1[\s\S]*notify command failed \(exit 7\)/);
});

test('patrol: each finding, said once, and again after it was gone', { skip }, async (t) => {
  const s = setup(t);
  assert.match(s.ok('patrol'), /nothing found/);
  s.launch('echo');
  s.ok('crew', 'app-1', 'b', '--brief', s.brief, '--agent', 'idle');
  assert.match(s.ok('patrol'), /nothing found/);

  s.ok('send', 'app-1-cap', 'Do you want to continue? (y/n)');
  await s.screen('app-1-cap', (text) => text.includes('got:Do you want'));
  const sitrep = s.state('ships', 'app-1', 'sitrep.md');
  writeFileSync(sitrep, report());
  const dry = s.ok('patrol', '--max-age', '0', '--dry-run');
  assert.match(dry, /waits-on-person {2}app-1-cap/);
  assert.match(dry, /sitrep-ready/);
  assert.match(dry, /app-1 {2}old/);
  assert.equal(s.notes().length, 0);
  assert.deepEqual(JSON.parse(readFileSync(s.state('patrol.json'), 'utf8')).notified, []);

  s.ok('patrol', '--max-age', '0');
  assert.equal(s.notes().length, 3);
  assert.ok(s.notes().every((n) => n.startsWith('patrol|app-1|')));
  s.ok('patrol', '--max-age', '0');
  assert.equal(s.notes().length, 3);

  s.ok('patrol'); // "old" is gone, so its key is forgotten
  s.ok('patrol', '--max-age', '0');
  assert.equal(s.notes().length, 4);

  s.ok('kill', 'app-1-cap');
  assert.match(s.ok('patrol'), /captain-stopped {2}app-1-cap: .*app-1-crew-b/);
  assert.equal(s.notes().length, 5);
});

test('patrol: the prompt patterns can be replaced, and a failed notify is tried again', { skip }, async (t) => {
  const s = setup(t, { notifyCommand: 'exit 1', patrol: { promptPatterns: ['ready\\?', '('] } });
  s.launch('echo');
  s.ok('send', 'app-1-cap', 'Ready?');
  await s.screen('app-1-cap', (text) => text.includes('got:Ready?'));
  const out = s.ok('patrol');
  assert.match(out, /waits-on-person/);
  assert.match(out, /bad pattern/);
  assert.deepEqual(JSON.parse(readFileSync(s.state('patrol.json'), 'utf8')).notified, []);
});

test('context: claude, codex and the agents with no reading', { skip }, (t) => {
  const s = setup(t, { contextLine: { claude: 150_000 } });
  s.launch('claude');
  const { sessionId } = s.row('launch');
  assert.match(sessionId, /^[0-9a-f-]{36}$/);
  assert.match(s.ok('status', 'app-1'), /app-1-cap live {2}no context reading\n/);

  s.transcript(sessionId, [
    answer('m1', usage(10, 10, 10, 1)), '{broken',
    answer('m2', usage(4000, 70_000, 10_000, 500)),
    answer('m3', usage(0, 0, 0, 0)),
  ]);
  assert.match(s.ok('status', 'app-1'), /context 84k \/ line 150k/);
  s.transcript(sessionId, ['not json']);
  assert.match(s.ok('status', 'app-1'), /no context reading\n/);

  s.ok('crew', 'app-1', 'x', '--brief', s.brief, '--agent', 'codex');
  const tree = s.state('worktrees', 'app-1');
  assert.match(s.ok('status', 'app-1'), /crew-x live {2}no context reading \(no single rollout file fits\)/);
  s.rollout('old', tree, [counts(9, 9, 0, 9)], new Date(Date.now() - 3_600_000));
  s.rollout('elsewhere', s.dir, [counts(9, 9, 0, 9)]);
  s.rollout('one', tree, [counts(1000, 1000, 0, 1), counts(32_000, 33_000, 0, 2)]);
  assert.match(s.ok('status', 'app-1'), /crew-x live {2}context 32k\n/);
  s.rollout('two', tree, [counts(5, 5, 0, 5)]);
  assert.match(s.ok('status', 'app-1'), /no single rollout file fits/);

  s.ok('crew', 'app-1', 'y', '--brief', s.brief, '--agent', 'idle');
  assert.match(s.ok('status', 'app-1'), /crew-y live {2}no context reading\n/);
});

test('handoff: ask once, then replace under the same name', { skip }, async (t) => {
  const s = setup(t, { contextLine: { claude: 1000 } });
  // The captain echoes what is typed into it.
  const seats = JSON.parse(readFileSync(s.state('seats.json'), 'utf8'));
  seats.agents.claude.command = seats.agents.echo.command;
  seats.agents.claude.autonomousArgs = [];
  delete seats.agents.claude.modelFlag;
  writeFileSync(s.state('seats.json'), JSON.stringify(seats));
  s.launch('claude');
  const first = s.row('launch');
  assert.match(s.ok('patrol'), /nothing found/);
  s.transcript(first.sessionId, [answer('m1', usage(500, 600, 100, 5))]);

  assert.match(s.ok('patrol', '--dry-run'), /context {2}app-1-cap: context 1k is over its line 1k/);
  assert.equal(s.row('handoff-asked'), undefined);

  assert.match(s.ok('patrol'), /Asked app-1-cap for a handoff file/);
  const { file } = s.row('handoff-asked');
  assert.equal(file, s.state('ships', 'app-1', 'handoff', 'app-1-cap-1.md'));
  await s.screen('app-1-cap', (text) => text.includes('got:Your context is nearly full'));
  assert.doesNotMatch(s.ok('patrol'), /Asked|replaced/);

  writeFileSync(file, '## Goal\nx\n'); // half written
  assert.doesNotMatch(s.ok('patrol'), /replaced/);
  const headings = ['Goal', 'Done', 'Left to do', 'Files touched', 'Branch and last commit', 'Checks run', 'Next step'];
  writeFileSync(file, headings.map((h) => `## ${h}\ntext\n`).join('\n'));
  assert.match(s.ok('patrol'), /app-1-cap was replaced by a fresh claude agent/);
  const next = s.row('handoff');
  assert.equal(next.terminal, 'app-1-cap');
  assert.equal(next.seat, 'captain');
  assert.notEqual(next.sessionId, first.sessionId);
  assert.match(readFileSync(file.replace(/md$/, 'screen.txt'), 'utf8'), /got:Your context/);
  assert.match(s.ok('ls'), /live=app-1-cap/);
  assert.ok(s.notes().some((n) => n.includes('was replaced')));
  // The key went with the replacement: a new crossing at the very next patrol is notified.
  const told = () => s.notes().filter((n) => n.includes('  context  ')).length;
  const before = told();
  s.transcript(next.sessionId, [answer('m2', usage(500, 600, 100, 5))]);
  assert.match(s.ok('patrol'), /Asked app-1-cap/);
  assert.equal(told(), before + 1);
});

test('handoff: never type into a question, and the budget command can stop a replacement', { skip }, async (t) => {
  const s = setup(t, { contextLine: { codex: 10 }, budgetCommand: '[ "$SHIPYARD_ACT" != handoff ]' });
  const seats = JSON.parse(readFileSync(s.state('seats.json'), 'utf8'));
  seats.agents.codex = { provider: 'openai', command: seats.agents.echo.command };
  writeFileSync(s.state('seats.json'), JSON.stringify(seats));
  s.launch('codex');
  s.rollout('one', s.state('worktrees', 'app-1'), [counts(50, 50, 0, 1)]);
  s.ok('send', 'app-1-cap', 'Proceed? [y/N]');
  await s.screen('app-1-cap', (text) => text.includes('got:Proceed?'));
  s.ok('patrol');
  assert.equal(s.row('handoff-asked'), undefined);
  for (let i = 0; i < 16; i += 1) s.ok('send', 'app-1-cap', 'next');
  await s.screen('app-1-cap', (text) => text.split('got:next').length > 16);
  s.ok('patrol');
  const { file } = s.row('handoff-asked');
  writeFileSync(file, ['Goal', 'Done', 'Left to do', 'Files touched', 'Branch and last commit', 'Checks run', 'Next step']
    .map((h) => `## ${h}\ntext\n`).join(''));
  assert.match(s.ok('patrol'), /handoff of app-1-cap failed: the budget command said no/);
  assert.equal(s.row('handoff'), undefined);
  assert.match(s.ok('ls'), /live=app-1-cap/);
});

test('meter: tokens per seat, and cost only from your price table', { skip }, (t) => {
  const s = setup(t);
  assert.match(s.ok('meter'), /No ships yet/);
  s.launch('claude');
  const { sessionId } = s.row('launch');
  s.transcript(sessionId, [
    answer('m1', usage(100, 1000, 200, 1)),
    answer('m1', usage(100, 1000, 200, 50)), // the same message again
    answer('m2', usage(900, 1000, 800, 950)),
  ]);
  const sub = join(s.dir, 'claude', 'some-project', sessionId, 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, 'agent-a.jsonl'), jsonl([answer('m9', usage(1000, 0, 0, 1000))]));
  let out = s.ok('meter', 'app-1');
  assert.match(out, /captain {2}claude:opus {2}input 2k {2}cache read 2k {2}cache write 1k {2}output 2k {2}cost not set/);

  s.ok('crew', 'app-1', 'x', '--brief', s.brief, '--agent', 'codex');
  s.rollout('one', s.state('worktrees', 'app-1'), [counts(1, 5000, 4000, 7)]);
  s.ok('crew', 'app-1', 'y', '--brief', s.brief, '--seat', 'scout', '--agent', 'idle');
  const price = { input: 1000, output: 2000, cacheRead: 0, cacheWrite: 0 };
  writeFileSync(s.state('prices.json'), JSON.stringify({ 'claude:opus': price }));
  out = s.ok('meter');
  assert.match(out, /captain .*cost \$6\.00/);
  assert.match(out, /builder {2}codex {2}input 1k {2}cache read 4k {2}cache write 0 {2}output 7 {2}cost not set/);
  assert.match(out, /scout {2}idle {2}no reading/);
  assert.match(out, /total .*incomplete: no reading for 1 session/);
  assert.equal(s.cli('meter', 'app-9').code, 1);
  for (const odd of ['null', '[]', '7']) {
    writeFileSync(s.state('prices.json'), odd);
    const r = s.cli('meter', 'app-1');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /captain .*cost not set/);
    assert.equal(r.out.match(/warning:/g).length, 1);
  }
});

test('patrol: a patrol.json with no list of keys is not an error', { skip }, (t) => {
  const s = setup(t);
  s.launch('idle');
  for (const odd of ['{}', 'null', '{"notified": 5}', '{"notified": [7]}']) {
    writeFileSync(s.state('patrol.json'), odd);
    assert.match(s.ok('patrol', '--max-age', '0'), /app-1 {2}old/);
  }
});

test('codex: a removed folder behind a symlink still fits its rollout file', (t) => {
  const s = sandbox(t);
  mkdirSync(join(s.dir, 'real'));
  symlinkSync(join(s.dir, 'real'), join(s.dir, 'link'));
  const sessions = join(s.dir, 'codex');
  const at = new Date();
  const day = join(sessions, ...at.toISOString().slice(0, 10).split('-'));
  mkdirSync(day, { recursive: true });
  const saved = process.env.SHIPYARD_CODEX_SESSIONS;
  process.env.SHIPYARD_CODEX_SESSIONS = sessions;
  t.after(() => {
    if (saved === undefined) delete process.env.SHIPYARD_CODEX_SESSIONS;
    else process.env.SHIPYARD_CODEX_SESSIONS = saved;
  });
  // Neither spelling of the folder exists any more, as after a dock.
  for (const [written, recorded] of [['real', 'link'], ['link', 'real'], ['link', 'link']]) {
    const meta = { type: 'session_meta', payload: { cwd: join(s.dir, written, 'gone', 'tree'), timestamp: at.toISOString() } };
    writeFileSync(join(day, 'rollout-a.jsonl'), jsonl([meta, counts(5, 9, 0, 1)]));
    const session = { agent: 'codex', cwd: join(s.dir, recorded, 'gone', 'tree'), at: new Date(at - 1000).toISOString() };
    assert.equal(readUsage(session)?.input, 9, `${written} / ${recorded}`);
  }
});

test('prepare: writes AGENTS.md only when absent, records commands, reports a failing test', (t) => {
  const s = sandbox(t);
  const repo = s.repo('proj');
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { build: 'node -e 0', test: 'echo no-such-luck && exit 1' } }));
  s.git(repo, 'add', '.');
  s.git(repo, 'commit', '-q', '-m', 'Add package');
  assert.equal(s.cli('add', repo, '--test', 'true').code, 2);

  const r = s.cli('add', repo, '--name', 'app', '--prepare');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /build command: npm run build \(a guess from package.json/);
  assert.match(r.out, /build: passed/);
  assert.match(r.out, /test: failed \(exit 1\)[\s\S]*no-such-luck/);
  assert.match(r.out, /Missing: AGENTS.md/);
  assert.match(r.out, /merge shipyard\/prepare/);
  const entry = JSON.parse(readFileSync(join(s.state, 'islands.json'), 'utf8')).app;
  assert.deepEqual([entry.build, entry.test], ['npm run build', 'npm test']);
  assert.ok(!existsSync(join(repo, 'AGENTS.md')));
  assert.ok(!existsSync(join(s.state, 'worktrees', 'app-prepare')));
  assert.match(s.git(repo, 'show', 'shipyard/prepare:AGENTS.md'), /npm run build[\s\S]*npm test/);
  assert.match(s.cli('prepare', 'app').out, /already in/);

  assert.match(s.cli('prepare', 'app').out, /not merged into main/);
  // Once merged, the old branch is cleared by the next run.
  s.git(repo, 'merge', '-q', 'shipyard/prepare');
  const again = s.ok('prepare', 'app', '--build', 'true', '--test', 'true');
  assert.match(again, /It stays as it is[\s\S]*test: passed[\s\S]*Missing: nothing/);
  assert.equal(s.git(repo, 'branch', '--list', 'shipyard/*'), '');
  assert.equal(s.git(repo, 'status', '--porcelain'), '');
});

test('prepare: no commands, a slow command and a dirty worktree', (t) => {
  const s = sandbox(t, { config: { commandTimeoutSeconds: 1 } });
  s.idleState();
  const repo = s.repo('proj');
  s.ok('add', repo, '--name', 'app');
  assert.match(s.ok('prepare', 'app'), /Missing: a build command.*a test command/);
  s.git(repo, 'branch', '-D', 'shipyard/prepare');
  const r = s.cli('prepare', 'app', '--build', 'touch left-over', '--test', 'sleep 20; true');
  assert.equal(r.code, 1);
  assert.match(r.out, /test: failed \(timed out after 1 s\)/);
  assert.match(r.out, /Kept the worktree/);
});

test('the captain is told the recorded test command', { skip }, async (t) => {
  const s = setup(t);
  assert.equal(s.cli('prepare', 'app', '--test', 'false').code, 1);
  const seats = JSON.parse(readFileSync(s.state('seats.json'), 'utf8'));
  seats.agents.echo.command = ['sh', '-c', 'f="$SHIPYARD_HOME/message.txt"; printf "%s" "$1" >"$f.part"; mv "$f.part" "$f"; sleep 30', '--'];
  writeFileSync(s.state('seats.json'), JSON.stringify(seats));
  s.launch('echo');
  assert.match(await s.written('message.txt'), /test command of this project is: false/);
});

test('captain, crew and replacement are told the absolute path of the command', { skip }, async (t) => {
  const s = setup(t, { contextLine: { claude: 10 } });
  const seats = JSON.parse(readFileSync(s.state('seats.json'), 'utf8'));
  // Keeps its first message and SHIPYARD_BIN, then waits.
  const keep = 'for last; do :; done; f="$SHIPYARD_HOME/$SHIPYARD_TERMINAL.txt"; printf "%s\\n%s" "$SHIPYARD_BIN" "$last" >"$f.part"; mv "$f.part" "$f"; while read -r line; do :; done';
  seats.agents.claude = { ...seats.agents.claude, command: ['sh', '-c', keep, '--'] };
  writeFileSync(s.state('seats.json'), JSON.stringify(seats));
  const bin = s.state('bin', 'shipyard');
  const told = async (terminal) => {
    const [env, message] = (await s.written(`${terminal}.txt`)).split('\n');
    assert.equal(env, bin);
    assert.ok(message.includes(`use this path: ${bin} `), message);
    assert.match(message, /a plain shipyard may be another program/);
    assert.doesNotMatch(message, /"shipyard (crew|wait|sitrep|land|dock)/);
    return message;
  };

  s.launch('claude');
  const captain = await told('app-1-cap');
  for (const command of ['crew', 'wait', 'sitrep template', 'sitrep check', 'land', 'dock --auto']) {
    assert.ok(captain.includes(`"${bin} ${command} `), command);
  }
  s.ok('crew', 'app-1', 'b', '--brief', s.brief, '--agent', 'claude');
  await told('app-1-crew-b');

  s.transcript(s.row('launch').sessionId, [answer('m1', usage(500, 0, 0, 1))]);
  s.ok('patrol');
  writeFileSync(s.row('handoff-asked').file,
    ['Goal', 'Done', 'Left to do', 'Files touched', 'Branch and last commit', 'Checks run', 'Next step']
      .map((h) => `## ${h}\ntext\n`).join(''));
  writeFileSync(s.state('app-1-cap.txt'), '');
  assert.match(s.ok('patrol'), /was replaced/);
  assert.match(await told('app-1-cap'), /You are the new app-1-cap[\s\S]*handoff file/);
});

test('a spec ship: dock runs the test of the spec and refuses when it fails', { skip }, (t) => {
  const s = setup(t);
  const bad = s.file('bad.md', '# Spec\n\n## Test\n\nrun it\n');
  assert.match(s.cli('launch', 'app', '--spec', bad, '--agent', 'idle').out, /one shell command/);
  const spec = s.file('spec.md', '# Spec\n\n## Test\n\n```sh\ntest -f made.txt || { echo not-made; exit 1; }\n```\n');
  assert.equal(s.cli('launch', 'app', '--spec', spec, '--brief', spec).code, 2);
  s.ok('launch', 'app', '--spec', spec, '--agent', 'idle');
  const tree = s.state('worktrees', 'app-1');
  writeFileSync(s.state('ships', 'app-1', 'sitrep.md'), report());
  const r = s.cli('dock', 'app-1');
  assert.equal(r.code, 1);
  assert.match(r.out, /not-made[\s\S]*spec test failed \(exit 1\)/);
  writeFileSync(join(tree, 'made.txt'), 'x');
  s.git(tree, 'add', '.');
  s.git(tree, 'commit', '-q', '-m', 'Make it');
  s.ok('land', 'app-1');
  assert.match(s.ok('dock', 'app-1'), /Running the spec test[\s\S]*Docked app-1/);
});

test('the notify examples are valid shell, and log.sh writes', (t) => {
  const s = sandbox(t);
  const dir = join(ROOT, 'examples', 'notify');
  for (const name of ['desktop.sh', 'webhook.sh', 'log.sh']) assert.equal(s.run('sh', ['-n', join(dir, name)]).code, 0);
  const log = join(s.dir, 'n.log');
  s.env.SHIPYARD_NOTIFY_LOG = log;
  Object.assign(s.env, { SHIPYARD_EVENT: 'dock', SHIPYARD_SHIP: 'a-1', SHIPYARD_MESSAGE: 'done' });
  assert.equal(s.run('sh', [join(dir, 'log.sh')]).code, 0);
  assert.match(readFileSync(log, 'utf8'), /dock {2}a-1 {2}done/);
});
