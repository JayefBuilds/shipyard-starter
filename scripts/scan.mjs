#!/usr/bin/env node
// Privacy scan: no personal data in the tracked files or in any commit.
// Generic rules are here. Your own words live in a file outside the repository.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PLACEHOLDERS = new Set(['you', 'me', 'user']);
const IDENTITY = /^\d+\+[^@]+@users\.noreply\.github\.com$/;

function privateIp(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.some((p) => p > 255)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127);
}

// [rule name, pattern, optional test(match, path) that says "this one is a hit"]
const RULES = [
  ['home-path', /\/(?:Users|home)\/([A-Za-z0-9._<>{}$*-]+)/g, (m, path) => {
    const name = m[1].replace(/\.+$/, '');
    if (/^[<{$*]/.test(name) || PLACEHOLDERS.has(name)) return false;
    return !(m[0].startsWith('/home/') && name === 'runner' && path.startsWith('.github/'));
  }],
  ['private-ip', /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g, (m) => privateIp(m[0])],
  ['tailnet-name', /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\b/gi],
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    (m) => !/noreply/i.test(m[0]) && !/@example\.com$/i.test(m[0])],
  ['token', /sk-ant-[A-Za-z0-9_-]+|\bsk-[A-Za-z0-9_-]{20,}|\bghp_[A-Za-z0-9]{10,}|\bgithub_pat_[A-Za-z0-9_]{10,}|\bAKIA[0-9A-Z]{16}\b|\bxox[bp]-[A-Za-z0-9-]+/g],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
];

/** Where each allowed word stands in the line as a whole word, without regard to case. */
function allowedSpans(line, allow) {
  const spans = [];
  for (const word of allow) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of line.matchAll(new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'gi'))) {
      spans.push([m.index, m.index + m[0].length]);
    }
  }
  return spans;
}

/** Every [rule, start, end] hit in one line. An allowed word hides only personal-term hits inside it. */
export function findHits(line, path, terms, allow = []) {
  const hits = [];
  for (const [rule, pattern, test] of RULES) {
    for (const m of line.matchAll(pattern)) {
      if (!test || test(m, path)) hits.push([rule, m.index, m.index + m[0].length]);
    }
  }
  const lower = line.toLowerCase();
  const spans = allowedSpans(line, allow);
  terms.forEach((term, i) => {
    for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + 1)) {
      if (spans.some(([start, end]) => start <= at && at + term.length <= end)) continue;
      hits.push([`personal-term #${i + 1}`, at, at + term.length]);
    }
  });
  return hits;
}

/** Replace every hit with ***, so no output repeats what it found. */
function mask(text, path, terms, allow) {
  const chars = text.split('');
  for (const [, start, end] of findHits(text, path, terms, allow)) chars.fill('\0', start, end);
  return chars.join('').replace(/\0+/g, '***');
}

function report(found, where, line, path, terms, allow) {
  const hits = findHits(line, path, terms, allow);
  if (hits.length === 0) return;
  const masked = mask(line, path, terms, allow);
  for (const [rule] of hits) {
    const from = Math.max(0, masked.indexOf('***') - 20);
    found.add(`${mask(where, path, terms, allow)}: ${rule}: ${masked.slice(from, from + 60).trim()}`);
  }
}

function git(dir, ...args) {
  // Your git settings must not change what the scan sees.
  const fixed = ['core.quotepath=off', 'log.showRoot=true', 'diff.noprefix=false', 'diff.mnemonicPrefix=false'];
  const config = fixed.flatMap((setting) => ['-c', setting]);
  const r = spawnSync('git', ['-C', dir, ...config, ...args], {
    encoding: 'utf8', maxBuffer: 512 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr}`);
  return r.stdout;
}

export function scanTree(root, terms, allow = []) {
  const found = new Set();
  for (const path of git(root, 'ls-files', '-z').split('\0').filter(Boolean)) {
    report(found, `file name ${path}`, path, path, terms, allow);
    const full = join(root, path);
    let content;
    try {
      const info = lstatSync(full);
      if (info.isSymbolicLink()) content = readlinkSync(full);
      else if (info.isFile()) content = readFileSync(full, 'utf8');
      else continue;
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (content.includes('\0')) continue;
    content.split('\n').forEach((line, i) => report(found, `${path}:${i + 1}`, line, path, terms, allow));
  }
  return [...found];
}

export function scanHistory(root, terms, allow = []) {
  const found = new Set();
  const out = git(root, 'log', '--all', '-p', '-m', '--no-ext-diff', '--no-textconv', '--no-color',
    '--format=%x00%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x00');
  const fields = out.split('\0');
  // After the leading empty field: sha, an, ae, cn, ce, message, diff for each commit.
  for (let i = 1; i + 6 < fields.length; i += 7) {
    const [sha, , authorEmail, , committerEmail, message, diff] = fields.slice(i, i + 7);
    const commit = `commit ${sha.slice(0, 10)}`;
    if (!IDENTITY.test(authorEmail)) found.add(`${commit}: identity: author e-mail is not a GitHub noreply address`);
    if (!IDENTITY.test(committerEmail)) found.add(`${commit}: identity: committer e-mail is not a GitHub noreply address`);
    for (const line of message.split('\n')) report(found, `${commit} message`, line, '', terms, allow);
    let path = '';
    let inHunk = false;
    for (const line of diff.split('\n')) {
      if (line.startsWith('diff --git ')) {
        inHunk = false;
        path = / b\/(.*)$/.exec(line)?.[1] ?? '';
        report(found, `${commit} file name`, path, path, terms, allow);
      } else if (line.startsWith('@@')) inHunk = true;
      else if (inHunk && line.startsWith('+')) {
        report(found, `${commit} ${path}`, line.slice(1), path, terms, allow);
      }
    }
  }
  // Ref names and annotated tag messages are published too.
  for (const line of git(root, 'for-each-ref', '--format=%(refname) %(contents)').split('\n')) {
    if (!/^refs\/(heads|remotes)\//.test(line)) report(found, 'ref or tag', line, '', terms, allow);
    else report(found, 'ref name', line.split(' ')[0], '', terms, allow);
  }
  return [...found];
}

function loadTerms(explicit) {
  const named = explicit ?? process.env.SHIPYARD_SCAN_TERMS;
  const fallback = join(process.env.HOME || homedir(), '.config', 'shipyard-scan', 'terms.txt');
  const file = named || (existsSync(fallback) ? fallback : null);
  if (!file) return null;
  const lines = readFileSync(file, 'utf8').split('\n')
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && !l.startsWith('#'));
  // A line "!word" allows that word: a term inside it, as a whole word, is not a hit.
  return {
    terms: lines.filter((l) => !l.startsWith('!')),
    allow: lines.filter((l) => l.startsWith('!')).map((l) => l.slice(1).trim()).filter(Boolean),
  };
}

function main(args) {
  let tree = false;
  let history = false;
  let termsFile;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--tree') tree = true;
    else if (args[i] === '--history') history = true;
    else if (args[i] === '--terms' && args[i + 1]) termsFile = args[i += 1];
    else {
      console.error('Usage: scan.mjs [--tree] [--history] [--terms <file>]');
      return 2;
    }
  }
  if (!tree && !history) tree = history = true;
  let words;
  try {
    words = loadTerms(termsFile);
  } catch (error) {
    console.error(`scan: cannot read the terms file (${error.code}).`);
    return 2;
  }
  const terms = words?.terms;
  const allow = words?.allow ?? [];
  if (!words) console.log('scan: no terms file found; only the generic rules ran.');
  const root = git(process.cwd(), 'rev-parse', '--show-toplevel').trim();
  const hits = [
    ...(tree ? scanTree(root, terms ?? [], allow) : []),
    ...(history ? scanHistory(root, terms ?? [], allow) : []),
  ];
  for (const hit of hits) console.log(hit);
  const what = [tree && 'tree', history && 'history'].filter(Boolean).join(' and ');
  const counts = words ? ` (${terms.length} personal terms${allow.length ? `, ${allow.length} allowed` : ''})` : '';
  console.log(`scan: ${hits.length} hit(s) in ${what}${counts}.`);
  return hits.length ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
