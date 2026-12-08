import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLI, sandbox } from './helpers.mjs';

test('install, run again, dry run, uninstall', (t) => {
  const s = sandbox(t);
  const bin = join(s.dir, 'bin');
  assert.match(s.ok('install', '--bin-dir', bin, '--dry-run'), /Would:/);
  assert.ok(!existsSync(bin) && !existsSync(s.state));
  assert.match(s.ok('install', '--bin-dir', bin), /Installed/);
  assert.equal(readlinkSync(join(bin, 'shipyard')), CLI);
  assert.equal(JSON.parse(readFileSync(join(s.state, 'config.json'))).autonomous, false);
  assert.match(s.ok('install', '--bin-dir', bin), /Nothing to do/);
  assert.match(s.ok('uninstall'), /Removed[\s\S]*state folder stays/);
  assert.ok(!existsSync(join(bin, 'shipyard')) && existsSync(s.state));
});

test('a foreign file at the link path: refuse and write nothing', (t) => {
  const s = sandbox(t);
  const bin = join(s.dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'shipyard'), 'mine');
  const r = s.cli('install', '--bin-dir', bin);
  assert.equal(r.code, 1);
  assert.match(r.out, /nothing was written[\s\S]*already exists/);
  assert.equal(readFileSync(join(bin, 'shipyard'), 'utf8'), 'mine');
  assert.ok(!existsSync(s.state));
  assert.match(s.ok('uninstall', '--bin-dir', bin), /does not point to this checkout/);
});

test('a foreign state folder: every conflict is named, nothing changes', (t) => {
  const s = sandbox(t);
  mkdirSync(s.state);
  writeFileSync(join(s.state, 'notes.txt'), 'other tool');
  const bin = join(s.dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'shipyard'), 'mine');
  const r = s.cli('install', '--bin-dir', bin);
  assert.equal(r.code, 1);
  assert.equal(r.out.match(/ {2}- /g).length, 2);
  assert.deepEqual(readdirSync(s.state), ['notes.txt']);
  assert.equal(s.cli('add', s.repo('p')).code, 1);
  assert.deepEqual(readdirSync(s.state), ['notes.txt']);
});

test('doctor reports a foreign state folder and does not read its files', (t) => {
  const s = sandbox(t);
  mkdirSync(s.state);
  writeFileSync(join(s.state, 'install.json'), 'not ours');
  const r = s.cli('doctor');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /did not make/);
  assert.doesNotMatch(r.out, /Failed:/);
});

test('usage errors exit 2 and every command has help', async (t) => {
  const s = sandbox(t);
  const { COMMANDS } = await import('../src/cli.mjs');
  assert.equal(s.cli('nope').code, 2);
  assert.equal(s.cli('launch').code, 2);
  assert.equal(s.cli('ls', '--bad').code, 2);
  for (const name of Object.keys(COMMANDS)) assert.match(s.ok(name, '--help'), /Usage:[\s\S]*Example:/);
});
