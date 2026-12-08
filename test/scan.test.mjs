// Fixture strings are built from parts, so this file passes the scan itself.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, sandbox } from './helpers.mjs';

const SCAN = join(ROOT, 'scripts', 'scan.mjs');
const TERM = ['zorb', 'lax'].join('');

function setup(t) {
  const s = sandbox(t);
  const repo = s.repo('fixture');
  const terms = s.file('terms.txt', `# comment\n${TERM}\n`);
  const commit = (name, content, message = 'Add a file') => {
    writeFileSync(join(repo, name), content);
    s.git(repo, 'add', name);
    s.git(repo, 'commit', '-q', '-m', message);
  };
  const scan = (...args) => s.run(process.execPath, [SCAN, ...args], { cwd: repo });
  return { s, repo, terms, commit, scan };
}

test('a clean repository passes, and says when no terms file ran', (t) => {
  const { commit, scan } = setup(t);
  commit('ok.md', `/home/you /Users/<name> 8.8.8.8 a@example.com bot@users.noreply.github.com\n`);
  const r = scan('--tree', '--history');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /only the generic rules ran/);
});

test('each generic rule hits, and the output hides the match', (t) => {
  const { commit, scan } = setup(t);
  const secrets = {
    'home-path': ['', 'Users', 'realname', 'x'].join('/'),
    'private-ip': ['192', '168', '4', '7'].join('.'),
    'tailnet-name': ['box', 'tail1234', 'ts', 'net'].join('.'),
    email: ['somebody', 'mail.org'].join('@'),
    token: `gh${'p_'}${'a1'.repeat(18)}`,
    'private-key': `-----BEGIN ${'RSA PRIVATE'} KEY-----`,
  };
  commit('bad.txt', `${Object.values(secrets).join('\n')}\n`);
  const r = scan('--tree');
  assert.equal(r.code, 1);
  for (const [rule, value] of Object.entries(secrets)) {
    assert.match(r.out, new RegExp(`bad\\.txt:\\d+: ${rule}`), r.out);
    assert.ok(!r.out.includes(value), `the output repeats the ${rule} match`);
  }
});

test('the CI runner home is allowed only under .github/', (t) => {
  const { s, repo, commit, scan } = setup(t);
  const path = ['', 'home', 'runner', 'work'].join('/');
  s.run('mkdir', [join(repo, '.github')]);
  commit('.github/ci.yml', path);
  assert.equal(scan('--tree').code, 0);
  commit('notes.md', path);
  assert.match(scan('--tree').out, /notes\.md:1: home-path/);
});

test('personal terms: tree, file names, removed content and commit messages', (t) => {
  const { s, repo, terms, commit, scan } = setup(t);
  commit('a.txt', `the ${TERM.toUpperCase()} plan\n`);
  commit('a.txt', 'clean now\n', `Remove ${TERM}`);
  assert.equal(scan('--tree', '--terms', terms).code, 0);
  const r = scan('--history', '--terms', terms);
  assert.equal(r.code, 1);
  assert.match(r.out, /commit \w+ a\.txt: personal-term #1/);
  assert.match(r.out, /commit \w+ message: personal-term #1/);
  assert.ok(!r.out.toLowerCase().includes(TERM), r.out);
  commit(`${TERM}.txt`, 'x\n');
  assert.match(scan('--tree', '--terms', terms).out, /file name \*\*\*\.txt: personal-term/);
  s.git(repo, 'tag', '-a', 'v1', '-m', `about ${TERM}`);
  assert.match(scan('--history', '--terms', terms).out, /ref or tag: personal-term/);
});

test('an allowed word passes only as a whole word; the term alone and in paths still hits', (t) => {
  const { s, commit, scan } = setup(t);
  const brand = `${TERM}Builds`;
  const terms = s.file('allow.txt', `${TERM}\n!${brand.toLowerCase()}\n`);
  commit('ok.md', `(c) ${brand}, ${brand.toUpperCase()} and github.com/${brand}/x\n`, `Credit ${brand}`);
  const ok = scan('--tree', '--history', '--terms', terms);
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /1 personal terms, 1 allowed/);
  const bad = {
    'path.md': `/x/${TERM}/y`,
    'bare.md': `the ${TERM} plan`,
    'tilde.md': `~/${TERM}`,
    'longer.md': `${brand}x`,
  };
  for (const [name, line] of Object.entries(bad)) {
    commit(name, `${line}\n`);
    assert.match(scan('--tree', '--terms', terms).out, new RegExp(`${name.replace('.', '\\.')}:1: personal-term #1`));
  }
  commit('home.md', `${['', 'Users', brand].join('/')}\n`);
  assert.match(scan('--tree', '--terms', terms).out, /home\.md:1: home-path/);
});

test('history: other branches count, and identity must be noreply', (t) => {
  const { s, repo, commit, scan } = setup(t);
  s.git(repo, 'checkout', '-q', '-b', 'side');
  s.git(repo, 'config', 'user.email', 'tester@example.com');
  commit('b.txt', 'b\n');
  s.git(repo, 'checkout', '-q', 'main');
  const r = scan('--history');
  assert.equal(r.code, 1);
  assert.match(r.out, /identity: author/);
  assert.match(r.out, /identity: committer/);
});

test('a named terms file that is missing is an error', (t) => {
  const { scan } = setup(t);
  assert.equal(scan('--terms', 'nope.txt').code, 2);
});
