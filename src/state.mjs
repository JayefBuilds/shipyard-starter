// The state folder: config, islands, the ledger and the decisions register.
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  renameSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { briefItems, parseSitrep } from './sitrep.mjs';
import { CLI, REPO, expandHome, now, refuse } from './util.mjs';

export const PRODUCT = 'shipyard-starter';
export const DEFAULT_CONFIG = {
  product: PRODUCT,
  backend: 'auto',
  autonomous: false,
  budgetCommand: null,
  worktreeRoot: null,
  notifyCommand: null,
  contextLine: {},
  patrol: { maxAgeHours: 24 },
  commandTimeoutSeconds: 600,
};

export const stateDir = () =>
  resolve(expandHome(process.env.SHIPYARD_HOME || join(homedir(), '.shipyard')));
export const inState = (...parts) => join(stateDir(), ...parts);
export const shipDir = (ship) => inState('ships', ship);
export const sitrepPath = (ship) => join(shipDir(ship), 'sitrep.md');

/** Check the SitRep of a ship against the contract and the items of its brief. */
export function checkShipSitrep(ship) {
  const brief = join(shipDir(ship), 'brief.md');
  const found = existsSync(brief);
  const items = found ? briefItems(readFileSync(brief, 'utf8')).length : 0;
  const result = parseSitrep(readFileSync(sitrepPath(ship), 'utf8'), { items });
  if (!found) result.problems.push(`The brief copy ${brief} is missing, so acceptance cannot be checked.`);
  return result;
}

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return refuse(`${file} is not valid JSON: ${error.message}`);
  }
}

export function writeJson(file, value) {
  writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(`${file}.tmp`, file);
}

/** Why the state folder cannot be used by this tool, or null. Writes nothing. */
export function foreignState() {
  const dir = stateDir();
  if (!existsSync(dir)) return null;
  if (!statSync(dir).isDirectory()) return `${dir} exists and is not a folder.`;
  if (readdirSync(dir).length === 0) return null;
  try {
    const config = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'));
    if (config.product === PRODUCT) return null;
  } catch {
    // no readable config: foreign
  }
  return `${dir} has content that this tool did not make. Set SHIPYARD_HOME to another folder.`;
}

export function ensureState() {
  const problem = foreignState();
  if (problem) refuse(problem);
  mkdirSync(inState('ships'), { recursive: true });
  if (!existsSync(inState('config.json'))) writeJson(inState('config.json'), DEFAULT_CONFIG);
}

export const loadConfig = () => ({ ...DEFAULT_CONFIG, ...readJson(inState('config.json'), {}) });

export function worktreeRoot(config = loadConfig()) {
  return config.worktreeRoot ? resolve(expandHome(config.worktreeRoot)) : inState('worktrees');
}

export const loadSeats = () =>
  readJson(inState('seats.json'), null) ?? readJson(join(REPO, 'config', 'seats.json'), null);

export const loadIslands = () => readJson(inState('islands.json'), {});
export const saveIslands = (islands) => writeJson(inState('islands.json'), islands);

function readLines(file) {
  if (!existsSync(file)) return [];
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      process.stderr.write(`warning: skipped a broken line in ${file}\n`);
    }
  }
  return rows;
}

function appendLine(file, row) {
  ensureState();
  appendFileSync(file, `${JSON.stringify(row)}\n`);
}

export const ledger = () => readLines(inState('ships.jsonl'));
export const record = (row) => appendLine(inState('ships.jsonl'), { at: now(), ...row });

/**
 * Each start of a terminal is a "session". A new start of the same name ends the one before.
 * `starts` has the newest session of each terminal; `asked` has the handoffs that wait.
 */
function addSession(ship, row, terminal, seat, cwd) {
  const before = ship.starts.get(terminal);
  if (before) before.end = row.at;
  const { at, agent, model = null, provider, sessionId = null } = row;
  const session = { terminal, seat, cwd, at, end: null, agent, model, provider, sessionId };
  ship.sessions.push(session);
  ship.starts.set(terminal, session);
  ship.asked.delete(terminal);
}

/** Ships as the ledger tells it, in launch order. */
export function ships() {
  const map = new Map();
  for (const row of ledger()) {
    if (row.act === 'launch') {
      const ship = {
        ...row, state: 'launched', terminals: [`${row.ship}-cap`], crew: [], refusal: null,
        sessions: [], starts: new Map(), asked: new Map(),
      };
      addSession(ship, row, `${row.ship}-cap`, 'captain', row.worktree);
      map.set(row.ship, ship);
      continue;
    }
    const ship = map.get(row.ship);
    if (!ship) continue;
    if (row.act === 'launch-failed') map.delete(row.ship);
    if (row.act === 'crew') {
      ship.crew.push(row);
      if (!ship.terminals.includes(row.terminal)) ship.terminals.push(row.terminal);
      addSession(ship, row, row.terminal, row.seat, row.cwd);
    }
    if (row.act === 'handoff') addSession(ship, row, row.terminal, row.seat, row.cwd);
    if (row.act === 'handoff-asked') ship.asked.set(row.terminal, row);
    if (row.act === 'dock-refused') ship.refusal = row;
    if (row.act === 'dock') {
      Object.assign(ship, { state: 'docked', status: row.status });
      for (const session of ship.starts.values()) session.end = row.at;
    }
  }
  return map;
}

export function getShip(name) {
  return ships().get(name) ?? refuse(`There is no ship "${name}". See: shipyard ls --all`);
}

export const decisionRows = () => readLines(inState('decisions.jsonl'));
export const recordDecision = (row) => appendLine(inState('decisions.jsonl'), { at: now(), ...row });

export function openDecisions() {
  const rows = decisionRows();
  const answered = new Set(rows.filter((r) => r.type === 'answer').map((r) => r.id));
  return rows.filter((r) => r.type === 'open' && !answered.has(r.id));
}

/** A `shipyard` command inside the state folder, for the PATH of every agent. */
export function ensureShim() {
  const link = inState('bin', 'shipyard');
  mkdirSync(inState('bin'), { recursive: true });
  try {
    if (readlinkSync(link) === CLI) return inState('bin');
    unlinkSync(link);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  symlinkSync(CLI, link);
  return inState('bin');
}
