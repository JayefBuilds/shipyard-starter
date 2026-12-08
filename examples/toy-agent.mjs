#!/usr/bin/env node
// A stand-in for a coding agent. No model, no API key. It walks one ship from brief to dock,
// so you can see every step that a real captain takes.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const {
  SHIPYARD_SHIP: ship, SHIPYARD_TERMINAL: terminal, SHIPYARD_WORKTREE: worktree,
  SHIPYARD_SITREP: sitrep, SHIPYARD_HOME: home,
} = process.env;

if (!ship) {
  console.error('toy agent: run me through "shipyard launch <island> --brief <file> --agent toy".');
  process.exit(2);
}
if (!terminal?.endsWith('-cap')) {
  console.log(`toy crew in ${terminal}: no model here, so there is nothing to do.`);
  process.exit(0);
}

const step = (text) => console.log(`toy captain: ${text}`);
function sh(command, ...args) {
  step(`$ ${command} ${args.join(' ')}`);
  const r = spawnSync(command, args, { cwd: worktree, encoding: 'utf8' });
  process.stdout.write(`${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `${r.error.message}\n` : ''}`);
  if (r.status !== 0) {
    step(`stopped: ${command} failed`);
    process.exit(1);
  }
  return r.stdout;
}

const briefFile = join(home, 'ships', ship, 'brief.md');
const brief = readFileSync(briefFile, 'utf8');
step(`read the brief (${brief.split('\n')[0]})`);

appendFileSync(join(worktree, 'TOY.md'), `Ship ${ship} was here.\n`);
step('appended one line to TOY.md');
sh('git', 'add', 'TOY.md');
sh('git', 'commit', '-m', `Add a line to TOY.md (${ship})`);
const head = sh('git', 'rev-parse', '--short', 'HEAD').trim();
sh('shipyard', 'land', ship);

let report = sh('shipyard', 'sitrep', 'template', '--ship', ship);
report = report
  .replace('<done|partial|blocked>', 'done')
  .replace('<what you did>', 'I added one line to TOY.md and landed it.')
  .replace('<command and observed result>', `Commit ${head} is on the base branch.`)
  .replace('<who> — <verdict>', 'none — toy run, no model')
  .replace('<approve|changes|none>', 'none')
  .replace(/<met\|not met> — <evidence for: (.*)>/g, 'met — $1');
writeFileSync(sitrep, report);
step(`wrote the SitRep to ${sitrep}`);
sh('shipyard', 'sitrep', 'check', '--ship', ship);
step('docking; this ends my terminal');
sh('shipyard', 'dock', '--auto', ship);
