// meter: tokens per ship and per seat. Cost only from a price table that you write.
import { existsSync, readFileSync } from 'node:fs';
import { readUsage, short } from '../context.mjs';
import { getShip, inState, ships } from '../state.mjs';
import { refuse } from '../util.mjs';

const KINDS = ['input', 'cacheRead', 'cacheWrite', 'output'];

/** `prices.json`: dollars per million tokens, keyed "agent:model" or "agent". */
function loadPrices() {
  const file = inState('prices.json');
  if (!existsSync(file)) return {};
  let prices;
  try {
    prices = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return refuse(`${file} is not valid JSON: ${error.message}`);
  }
  if (prices && typeof prices === 'object' && !Array.isArray(prices)) return prices;
  process.stderr.write(`warning: ${file} is not a JSON object of price rows, so no cost is set.\n`);
  return {};
}

function costOf(prices, { agent, model }, usage) {
  const row = (model && prices[`${agent}:${model}`]) || prices[agent];
  if (!row || !KINDS.every((k) => Number.isFinite(row[k]))) return null;
  return KINDS.reduce((sum, k) => sum + (usage[k] * row[k]) / 1_000_000, 0);
}

const tokens = (u) =>
  `input ${short(u.input)}  cache read ${short(u.cacheRead)}  cache write ${short(u.cacheWrite)}  output ${short(u.output)}`;
const money = (cost) => (cost === null ? 'cost not set' : `cost $${cost.toFixed(2)}`);

function report(ship, prices) {
  // One line per seat and agent. A seat can have several sessions (crew, handoffs).
  const lines = new Map();
  for (const session of ship.sessions) {
    const who = session.model ? `${session.agent}:${session.model}` : session.agent;
    const key = `${session.seat}  ${who}`;
    const line = lines.get(key) ?? { session, usage: null, missing: 0 };
    lines.set(key, line);
    const usage = readUsage(session);
    if (!usage) line.missing += 1;
    else if (!line.usage) line.usage = usage;
    else for (const k of KINDS) line.usage[k] += usage[k];
  }
  console.log(`${ship.ship}  (${ship.state})`);
  const total = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  let cost = 0;
  let missing = 0;
  for (const [key, line] of lines) {
    missing += line.missing;
    if (!line.usage) {
      console.log(`  ${key}  no reading`);
      cost = null;
      continue;
    }
    const own = costOf(prices, line.session, line.usage);
    cost = cost === null || own === null ? null : cost + own;
    for (const k of KINDS) total[k] += line.usage[k];
    const partly = line.missing ? `  (no reading for ${line.missing} session(s))` : '';
    console.log(`  ${key}  ${tokens(line.usage)}  ${money(own)}${partly}`);
  }
  // A total cost with a part left out would look smaller than it is, so say nothing then.
  const sum = missing ? `incomplete: no reading for ${missing} session(s)` : money(cost);
  if ([...lines.values()].some((line) => line.usage)) console.log(`  total  ${tokens(total)}  ${sum}`);
}

export function meter([name]) {
  const wanted = name ? [getShip(name)] : [...ships().values()];
  if (wanted.length === 0) console.log('No ships yet.');
  const prices = loadPrices();
  for (const ship of wanted) report(ship, prices);
}
