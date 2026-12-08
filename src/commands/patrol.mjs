// patrol: look at every open ship, say what needs attention, and hand over full contexts.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backend } from '../backend/index.mjs';
import { readContext, short } from '../context.mjs';
import { handOff } from '../handoff.mjs';
import { notify } from '../notify.mjs';
import {
  checkShipSitrep, ensureState, inState, loadConfig, ships, sitrepPath, writeJson,
} from '../state.mjs';
import { Usage, findOnPath } from '../util.mjs';

const PROMPTS = [
  'trust (this|the files in this) folder',
  '\\b(allow|approve|permit)\\b.*\\?',
  '\\(y/n\\)',
  '\\[y/n\\]',
  'press enter',
  'do you want',
];
const SCREEN_LINES = 15;

function patterns(config) {
  return (config.patrol?.promptPatterns ?? PROMPTS).flatMap((text) => {
    try {
      return [new RegExp(text, 'i')];
    } catch {
      process.stderr.write(`warning: skipped a bad pattern in patrol.promptPatterns: ${text}\n`);
      return [];
    }
  });
}

/** The screen line that looks like a question to a person, or null. */
function question(terminals, name, wanted) {
  try {
    const lines = terminals.read(name, SCREEN_LINES).split('\n');
    return lines.find((line) => wanted.some((p) => p.test(line)))?.trim() ?? null;
  } catch {
    return null;
  }
}

function lookAt(ship, { config, maxAge, wanted, dryRun }) {
  if (!findOnPath(ship.backend).length) throw new Error(`${ship.backend} is not on PATH`);
  const terminals = backend(ship.backend);
  const running = new Set(terminals.list().filter((t) => t.alive).map((t) => t.name));
  const live = ship.terminals.filter((t) => running.has(t));
  const found = [];
  const add = (kind, terminal, text) => {
    const finding = { ship: ship.ship, kind, terminal, text };
    found.push(finding);
    return finding;
  };

  const cap = `${ship.ship}-cap`;
  const crew = live.filter((t) => t !== cap);
  if (!live.includes(cap) && crew.length) {
    add('captain-stopped', cap, `the captain is not running, but crew is: ${crew.join(', ')}`);
  }
  if (existsSync(sitrepPath(ship.ship))) {
    const { status, problems } = checkShipSitrep(ship.ship);
    if (!problems.length) add('sitrep-ready', null, `the SitRep (${status}) passes the check, but the ship is not docked`);
  }
  const hours = (Date.now() - Date.parse(ship.at)) / 3_600_000;
  if (hours > maxAge) add('old', null, `launched ${Math.floor(hours)} hours ago (limit ${maxAge})`);

  for (const terminal of live) {
    const asks = question(terminals, terminal, wanted);
    if (asks) add('waits-on-person', terminal, `waits on a person: ${asks.slice(0, 100)}`);

    const session = ship.starts.get(terminal);
    const line = config.contextLine?.[session.agent];
    const asked = ship.asked.get(terminal);
    const { tokens } = line ? readContext(session) : { tokens: null };
    const over = tokens !== null && tokens > line;
    if (!over && !asked) continue;
    const size = over ? `context ${short(tokens)} is over its line ${short(line)}` : 'a handoff was asked';
    const finding = add('context', terminal, size);
    // Typing into a question of the CLI could answer it, so leave such a terminal alone.
    if (!dryRun) finding.replaced = handOff({ ship, session, terminals, config, busy: Boolean(asks), live });
  }
  return found;
}

/** Only one patrol at a time may act. A lock older than ten minutes is left over. */
function lock() {
  const dir = inState('patrol.lock');
  try {
    if (Date.now() - statSync(dir).mtimeMs > 600_000) rmSync(dir, { recursive: true });
  } catch {
    // no lock
  }
  try {
    mkdirSync(dir);
    return () => rmSync(dir, { recursive: true, force: true });
  } catch (error) {
    if (error.code === 'EEXIST') return null;
    throw error;
  }
}

const keyOf = (f) => `${f.ship} ${f.kind} ${f.terminal ?? ''}`.trim();

export function patrol(_, values) {
  const config = loadConfig();
  const maxAge = Number(values['max-age'] ?? config.patrol?.maxAgeHours ?? 24);
  if (!(maxAge >= 0)) throw new Usage('--max-age must be a number of hours, 0 or more.');
  const dryRun = Boolean(values['dry-run']);
  if (!dryRun) ensureState();
  const unlock = dryRun ? () => {} : lock();
  if (!unlock) {
    console.log('Patrol: another patrol is running.');
    return;
  }
  try {
    const file = inState('patrol.json');
    let before = [];
    try {
      const { notified } = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(notified)) before = notified.filter((k) => typeof k === 'string');
    } catch {
      // first patrol, or a broken file: notify again
    }
    const wanted = patterns(config);
    const found = [];
    const unseen = [];
    for (const ship of ships().values()) {
      if (ship.state === 'docked') continue;
      try {
        found.push(...lookAt(ship, { config, maxAge, wanted, dryRun }));
      } catch (error) {
        process.stderr.write(`warning: could not look at ${ship.ship}: ${error.message}\n`);
        unseen.push(ship.ship);
      }
    }
    if (!found.length) console.log('Patrol: nothing found.');
    // Keep the keys of ships that could not be looked at. Forget those of findings that are gone.
    const keys = before.filter((k) => unseen.includes(k.split(' ')[0]));
    for (const f of found) {
      const text = `${f.ship}  ${f.kind}  ${f.terminal ? `${f.terminal}: ` : ''}${f.text}`;
      console.log(text);
      if (dryRun) continue;
      // A key is kept only once the message was delivered.
      const delivered = before.includes(keyOf(f)) || notify('patrol', f.ship, text);
      // After a replacement the key goes: the new agent can cross its line, and that is news.
      if (delivered && !f.replaced) keys.push(keyOf(f));
    }
    if (!dryRun) writeJson(file, { notified: keys });
  } finally {
    unlock();
  }
}
