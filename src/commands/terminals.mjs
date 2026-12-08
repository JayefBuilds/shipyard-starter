// ls, status, read, send, kill, wait
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { backend } from '../backend/index.mjs';
import { readContext, short } from '../context.mjs';
import { checkShipSitrep, getShip, loadConfig, shipDir, ships, sitrepPath } from '../state.mjs';
import { Usage, refuse } from '../util.mjs';

/** The names of the live terminals of one ship. */
export function liveTerminals(ship, cache = new Map()) {
  if (!cache.has(ship.backend)) {
    let list = [];
    try {
      list = backend(ship.backend).list();
    } catch (error) {
      process.stderr.write(`warning: ${error.message}\n`);
    }
    cache.set(ship.backend, new Set(list.filter((t) => t.alive).map((t) => t.name)));
  }
  return ship.terminals.filter((t) => cache.get(ship.backend).has(t));
}

/** The ship that owns a terminal. Only ship terminals can be read or changed. */
function owner(terminal) {
  for (const ship of ships().values()) {
    if (ship.terminals.includes(terminal)) return ship;
  }
  return refuse(`"${terminal}" is not a terminal of any ship. See: shipyard ls --all`);
}

export const savedScreen = (ship, terminal) => join(shipDir(ship), `${terminal}.screen.txt`);

export function ls(_, values) {
  const cache = new Map();
  const rows = [...ships().values()].filter((s) => values.all || s.state !== 'docked');
  if (rows.length === 0) console.log(values.all ? 'No ships yet.' : 'No open ships. See: shipyard ls --all');
  for (const ship of rows) {
    const live = liveTerminals(ship, cache);
    console.log(`${ship.ship}  island=${ship.island}  state=${ship.state}  live=${live.join(',') || 'none'}`);
  }
}

function contextText(session, lines) {
  const { tokens, note } = readContext(session);
  if (tokens === null) return note;
  const line = lines?.[session.agent];
  return `context ${short(tokens)}${line ? ` / line ${short(line)}` : ''}`;
}

export function status([name]) {
  const ship = getShip(name);
  const live = liveTerminals(ship);
  console.log(`ship:     ${ship.ship}`);
  console.log(`island:   ${ship.island} (${ship.islandPath})`);
  console.log(`state:    ${ship.state}${ship.status ? ` (${ship.status})` : ''}`);
  console.log(`branch:   ${ship.branch} (base ${ship.base})`);
  console.log(`worktree: ${ship.worktree}${existsSync(ship.worktree) ? '' : ' (removed)'}`);
  console.log(`backend:  ${ship.backend}`);
  const { contextLine } = loadConfig();
  for (const terminal of ship.terminals) {
    const context = contextText(ship.starts.get(terminal), contextLine);
    console.log(`terminal: ${terminal} ${live.includes(terminal) ? 'live' : 'ended'}  ${context}`);
  }
  const file = sitrepPath(name);
  if (!existsSync(file)) console.log(`sitrep:   not written yet (${file})`);
  else {
    const result = checkShipSitrep(name);
    console.log(`sitrep:   ${result.status ?? 'no status'}, ${result.problems.length} problem(s) (${file})`);
  }
  if (ship.state !== 'docked' && ship.refusal) {
    console.log(`last dock refusal: ${ship.refusal.reasons.join(' | ')}`);
  }
}

export function read([terminal], values) {
  const lines = Number(values.lines ?? 40);
  if (!Number.isInteger(lines) || lines < 1) throw new Usage('--lines must be a whole number above 0.');
  const ship = owner(terminal);
  const saved = savedScreen(ship.ship, terminal);
  if (ship.state === 'docked' && existsSync(saved)) {
    process.stdout.write(`${readFileSync(saved, 'utf8').trimEnd().split('\n').slice(-lines).join('\n')}\n`);
    return;
  }
  process.stdout.write(backend(ship.backend).read(terminal, lines));
}

export function send([terminal, ...words]) {
  backend(owner(terminal).backend).send(terminal, words.join(' '));
  console.log(`Sent to ${terminal}.`);
}

export function kill([terminal]) {
  backend(owner(terminal).backend).kill(terminal);
  console.log(`Ended ${terminal}.`);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function wait([name], values) {
  const timeout = Number(values.timeout ?? 3600);
  if (!(timeout > 0)) throw new Usage('--timeout must be a number of seconds above 0.');
  getShip(name);
  const end = Date.now() + timeout * 1000;
  const every = Math.min(3000, timeout * 250);
  for (;;) {
    let ship = getShip(name);
    if (ship.state === 'docked' && existsSync(sitrepPath(name))) {
      // Dock ends the terminals after it writes the row. Give that a moment.
      for (let i = 0; i < 20 && liveTerminals(ship).length; i += 1) await sleep(250);
      console.log(`${name} is docked (${ship.status}). SitRep: ${sitrepPath(name)}`);
      return 0;
    }
    if (liveTerminals(ship).length === 0) {
      ship = getShip(name);
      if (ship.state === 'docked') continue;
      console.log(`All terminals of ${name} have ended, and it is not docked. Look: shipyard status ${name}`);
      return 0;
    }
    if (Date.now() >= end) {
      console.log(`Timed out after ${timeout} s: ${name} still runs (${liveTerminals(ship).join(', ')}).`);
      return 1;
    }
    await sleep(Math.max(100, Math.min(every, end - Date.now())));
  }
}
