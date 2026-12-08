// prepare: record how a project builds and tests, try it in a fresh worktree, and say what is missing.
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { branchExists, git, gitOut } from '../git.mjs';
import { runLimited, timeLimit } from '../limited.mjs';
import { ensureState, inState, loadConfig, loadIslands, saveIslands, worktreeRoot } from '../state.mjs';
import { REPO, refuse } from '../util.mjs';

const BRANCH = 'shipyard/prepare';

const read = (dir, name) => {
  try {
    return readFileSync(join(dir, name), 'utf8');
  } catch {
    return null;
  }
};

/** [file it came from, command] for build and test, from the usual project files. */
export function guess(dir) {
  const found = {};
  const offer = (kind, from, command) => {
    found[kind] ??= { from, command };
  };
  try {
    const { scripts = {} } = JSON.parse(read(dir, 'package.json'));
    if (scripts.build) offer('build', 'package.json', 'npm run build');
    // "npm init" writes a test script that only fails.
    if (scripts.test && !scripts.test.includes('no test specified')) offer('test', 'package.json', 'npm test');
  } catch {
    // no package.json, or a broken one
  }
  const make = read(dir, 'Makefile') ?? '';
  for (const kind of ['build', 'test']) {
    if (new RegExp(`^${kind}\\s*:(?!=)`, 'm').test(make)) offer(kind, 'Makefile', `make ${kind}`);
  }
  if (existsSync(join(dir, 'Cargo.toml'))) {
    offer('build', 'Cargo.toml', 'cargo build');
    offer('test', 'Cargo.toml', 'cargo test');
  }
  if (existsSync(join(dir, 'go.mod'))) {
    offer('build', 'go.mod', 'go build ./...');
    offer('test', 'go.mod', 'go test ./...');
  }
  if (existsSync(join(dir, 'pyproject.toml'))) offer('test', 'pyproject.toml', 'python3 -m pytest');
  return found;
}

function agentsMap(dir, island, commands) {
  const layout = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.name !== '.git')
    .map((e) => `- \`${e.name}${e.isDirectory() ? '/' : ''}\``)
    .sort();
  const values = {
    name: island,
    layout: layout.join('\n') || '- (empty)',
    build: commands.build ?? '# no build command recorded',
    test: commands.test ?? '# no test command recorded',
  };
  return readFileSync(join(REPO, 'templates', 'AGENTS.md'), 'utf8')
    .replace(/\{\{(\w+)\}\}/g, (all, key) => values[key] ?? all);
}

const present = (path) => {
  try {
    return Boolean(lstatSync(path));
  } catch {
    return false;
  }
};

/** A branch of an earlier run that is merged into the base holds nothing new. */
function clearMerged({ path, base }) {
  const merged = git(path, 'merge-base', '--is-ancestor', `refs/heads/${BRANCH}`, `refs/heads/${base}`).code === 0;
  if (!merged) {
    refuse(`the branch ${BRANCH} is already in ${path} and is not merged into ${base}. Merge it first.`);
  }
  // Never -D: git has the last word.
  const deleted = git(path, 'branch', '-d', BRANCH);
  if (deleted.code !== 0) refuse(`could not delete the merged branch ${BRANCH}: ${deleted.stderr.trim()}`);
}

export async function prepare([island], values) {
  const islands = loadIslands();
  const entry = islands[island] ?? refuse(`There is no island "${island}". See: shipyard islands`);
  ensureState();
  const config = loadConfig();
  const worktree = join(worktreeRoot(config), `${island}-prepare`);
  if (existsSync(worktree)) refuse(`${worktree} already exists. Remove it with: git -C ${entry.path} worktree remove ${worktree}`);
  if (branchExists(entry.path, BRANCH)) clearMerged(entry);
  mkdirSync(worktreeRoot(config), { recursive: true });
  gitOut(entry.path, 'worktree', 'add', '-b', BRANCH, worktree, `refs/heads/${entry.base}`);
  const start = gitOut(worktree, 'rev-parse', 'HEAD');

  const guesses = guess(worktree);
  const commands = {};
  for (const kind of ['build', 'test']) {
    commands[kind] = values[kind] ?? entry[kind] ?? guesses[kind]?.command;
    if (commands[kind]) entry[kind] = commands[kind];
    const guessed = !values[kind] && commands[kind] && commands[kind] === guesses[kind]?.command;
    console.log(`${kind} command: ${commands[kind] ?? 'none'}${guessed ? ` (a guess from ${guesses[kind].from}; change it with --${kind})` : ''}`);
  }
  saveIslands(islands);

  const missing = ['build', 'test'].filter((k) => !commands[k]).map((k) => `a ${k} command (--${k} <cmd>)`);
  if (present(join(worktree, 'AGENTS.md'))) console.log('AGENTS.md: the project has one. It stays as it is.');
  else if (present(join(entry.path, 'AGENTS.md'))) {
    console.log(`AGENTS.md: ${entry.path} has one that is not committed on ${entry.base}. Nothing written.`);
    missing.push(`AGENTS.md on ${entry.base}`);
  } else {
    missing.push('AGENTS.md (the project had none)');
    writeFileSync(join(worktree, 'AGENTS.md'), agentsMap(worktree, island, commands), { flag: 'wx' });
    const added = git(worktree, 'add', 'AGENTS.md');
    const commit = added.code === 0 ? git(worktree, 'commit', '-m', 'Add AGENTS.md') : added;
    console.log(commit.code === 0
      ? `AGENTS.md: written and committed on branch ${BRANCH}.`
      : `AGENTS.md: written in ${worktree}, but the commit failed: ${commit.stderr.trim()}`);
  }

  let failed = false;
  mkdirSync(inState('prepare'), { recursive: true });
  for (const kind of ['build', 'test']) {
    if (!commands[kind]) {
      console.log(`${kind}: not run (no command)`);
      continue;
    }
    const log = inState('prepare', `${island}-${kind}.log`);
    const r = await runLimited(commands[kind], { cwd: worktree, seconds: timeLimit(config), log });
    console.log(r.ok ? `${kind}: passed` : `${kind}: failed (${r.why}). Full output: ${log}\n${r.tail}`);
    failed ||= !r.ok;
  }
  console.log(`Missing: ${missing.join('; ') || 'nothing'}`);

  // No --force: git keeps a worktree that has changes.
  const removed = git(entry.path, 'worktree', 'remove', worktree);
  if (removed.code !== 0) console.log(`Kept the worktree ${worktree}: it has changes.`);
  const head = git(entry.path, 'rev-parse', `refs/heads/${BRANCH}`).stdout.trim();
  if (head !== start) {
    console.log(`Kept branch ${BRANCH}. To merge it: git -C ${entry.path} merge ${BRANCH}`);
  } else if (removed.code === 0) git(entry.path, 'branch', '-d', BRANCH);
  return failed ? 1 : 0;
}
