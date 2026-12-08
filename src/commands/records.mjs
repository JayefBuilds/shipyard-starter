// sitrep, needs, decide, log
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseSitrep, template } from '../sitrep.mjs';
import {
  checkShipSitrep, getShip, ledger, openDecisions, recordDecision, shipDir, sitrepPath,
} from '../state.mjs';
import { Usage, expandHome, refuse } from '../util.mjs';

export function sitrep([action], values) {
  if (action === 'template') {
    if (!values.ship) throw new Usage('template needs --ship <ship>.');
    getShip(values.ship);
    const brief = join(shipDir(values.ship), 'brief.md');
    process.stdout.write(template(values.ship, existsSync(brief) ? readFileSync(brief, 'utf8') : ''));
    return 0;
  }
  if (action !== 'check') throw new Usage('Say "template" or "check".');
  if (Boolean(values.ship) === Boolean(values.file)) throw new Usage('check needs --ship <ship> or --file <path>.');
  if (values.ship) getShip(values.ship);
  const file = values.ship ? sitrepPath(values.ship) : resolve(expandHome(values.file));
  if (!existsSync(file)) refuse(`There is no SitRep at ${file}.`);
  const { status, problems } = values.ship
    ? checkShipSitrep(values.ship)
    : parseSitrep(readFileSync(file, 'utf8'));
  for (const problem of problems) console.log(`- ${problem}`);
  console.log(problems.length ? `SitRep has ${problems.length} problem(s).` : `SitRep is valid (${status}).`);
  return problems.length ? 1 : 0;
}

export function needs() {
  const open = openDecisions();
  if (open.length === 0) console.log('Nothing waits for you.');
  for (const d of open) {
    console.log(`${d.id}  [${d.class}] ${d.ship}: ${d.question}\n    Recommendation: ${d.recommendation}`);
  }
}

export function decide([id, ...words]) {
  if (!openDecisions().some((d) => d.id === id)) refuse(`There is no open decision "${id}". See: shipyard needs`);
  recordDecision({ type: 'answer', id, answer: words.join(' ') });
  console.log(`Closed ${id}.`);
}

export function log([island]) {
  const skip = new Set(['at', 'act', 'ship', 'island', 'islandPath', 'baseSha', 'worktree', 'cwd', 'sessionId']);
  const rows = ledger().filter((r) => !island || r.island === island);
  if (rows.length === 0) console.log('The ledger has no rows.');
  for (const row of rows) {
    const details = Object.entries(row)
      .filter(([key, v]) => !skip.has(key) && v !== null)
      .map(([key, v]) => `${key}=${Array.isArray(v) ? JSON.stringify(v) : v}`);
    console.log(`${row.at}  ${row.act}  ${row.ship}  ${details.join(' ')}`);
  }
}
