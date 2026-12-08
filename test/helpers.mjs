// A sandbox: temp HOME, temp state folder, temp git project, private tmux socket.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
export const CLI = join(ROOT, 'bin', 'shipyard.mjs');
export const NOREPLY = '1+tester@users.noreply.github.com';
export const hasTmux = spawnSync('tmux', ['-V']).status === 0;

/** Reads until `ready(value)` holds, and returns that value. For work that another process does. */
export async function waitFor(read, ready, seconds = 30) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const value = read();
    if (ready(value)) return value;
    assert.ok(Date.now() < end, `not ready after ${seconds} s; last value:\n${value}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

export function sandbox(t, { config } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'shipyard-test-')));
  const home = join(dir, 'home');
  const state = join(dir, 'state');
  mkdirSync(home);
  const socket = `sytest-${process.pid}-${dir.slice(-6)}`;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^(SHIPYARD_|GIT_|TMUX)/.test(k)),
  );
  Object.assign(env, {
    HOME: home, SHIPYARD_HOME: state, SHIPYARD_TMUX_SOCKET: socket, GIT_CONFIG_NOSYSTEM: '1',
  });
  t.after(() => {
    spawnSync('tmux', ['-L', socket, 'kill-server'], { env });
    rmSync(dir, { recursive: true, force: true });
  });

  const run = (cmd, args, extra = {}) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', env, cwd: dir, ...extra });
    return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const cli = (...args) => run(process.execPath, [CLI, ...args]);
  const ok = (...args) => {
    const r = cli(...args);
    assert.equal(r.code, 0, `shipyard ${args.join(' ')}\n${r.out}`);
    return r.out;
  };
  const git = (repo, ...args) => {
    const r = run('git', ['-C', repo, ...args]);
    assert.equal(r.code, 0, `git ${args.join(' ')}\n${r.out}`);
    return r.out.trim();
  };
  const repo = (name, email = NOREPLY) => {
    const path = join(dir, name);
    mkdirSync(path);
    git(path, 'init', '-q', '-b', 'main');
    git(path, 'config', 'user.name', 'Tester');
    git(path, 'config', 'user.email', email);
    git(path, 'commit', '-q', '--allow-empty', '-m', 'Start');
    return path;
  };
  const file = (name, content) => {
    const path = join(dir, name);
    writeFileSync(path, content);
    return path;
  };
  const ledger = () => readFileSync(join(state, 'ships.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

  /** A state folder that uses tmux and has an agent that only waits. */
  const idleState = () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'config.json'),
      JSON.stringify({ product: 'shipyard-starter', backend: 'tmux', ...config }));
    const seats = JSON.parse(readFileSync(join(ROOT, 'config', 'seats.json'), 'utf8'));
    for (const [name, provider] of [['idle', 'idle'], ['other', 'other']]) {
      seats.agents[name] = { provider, command: ['node', '-e', 'setInterval(() => {}, 1000)', '--'] };
    }
    const echo = 'echo started; while read -r line; do echo "got:$line"; done';
    seats.agents.echo = { provider: 'echo', command: ['sh', '-c', echo, '--'] };
    writeFileSync(join(state, 'seats.json'), JSON.stringify(seats));
  };
  return { dir, home, state, env, socket, run, cli, ok, git, repo, file, ledger, idleState };
}

export const report = ({ status = 'done', notDone = '- None.', decisions = '- None.', next = '- None.' } = {}) => `
## Status
${status}

## Done
- The change.

## Not done
${notDone}

## Blocked by
- None.

## Evidence
- Checks passed.
Review: none — test
Verdict: none

## Decisions
${decisions}

## Next
${next}
`;
