// launch, crew, models
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { backend, backendName } from '../backend/index.mjs';
import { branchExists, git, gitOut } from '../git.mjs';
import { installed, pick } from '../seats.mjs';
import { sections } from '../sitrep.mjs';
import { budget, captainMessage, crewMessage, startTerminal } from '../start.mjs';
import {
  ensureState, getShip, ledger, loadConfig, loadIslands, loadSeats, record,
  shipDir, sitrepPath, stateDir, worktreeRoot,
} from '../state.mjs';
import { REPO, Usage, expandHome, refuse, run } from '../util.mjs';

const SEATS = ['builder', 'reviewer', 'integrator', 'scout'];
const NAME_LIMIT = 32;

function briefFile(path) {
  if (!path) throw new Usage('--brief <file> is required.');
  const file = resolve(expandHome(path));
  if (!existsSync(file) || !statSync(file).isFile()) refuse(`There is no brief file ${file}.`);
  return file;
}

/** Claim the next free ship name by making its folder. */
function claimShip(island, islandPath) {
  const used = ledger()
    .filter((r) => r.act === 'launch' && r.island === island)
    .map((r) => Number(r.ship.slice(island.length + 1)));
  mkdirSync(join(stateDir(), 'ships'), { recursive: true });
  for (let n = Math.max(0, ...used) + 1; ; n += 1) {
    const ship = `${island}-${n}`;
    if (branchExists(islandPath, `ship/${ship}`) || existsSync(join(worktreeRoot(), ship))) continue;
    try {
      mkdirSync(shipDir(ship));
      return ship;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

/** The one command in the code fence under "## Test" of a spec file. */
export function specTest(text) {
  const lines = sections(text).find((s) => s.name === 'Test')?.lines ?? [];
  const open = lines.findIndex((l) => /^\s*```/.test(l));
  const close = lines.findIndex((l, i) => i > open && /^\s*```/.test(l));
  const body = open >= 0 && close > open ? lines.slice(open + 1, close) : [];
  return body.length === 1 ? body[0].trim() : null;
}

export function launch([island], values) {
  if (values.spec && values.brief) throw new Usage('Use --brief or --spec, not both.');
  const brief = briefFile(values.spec ?? values.brief);
  const spec = values.spec ? specTest(readFileSync(brief, 'utf8')) : null;
  if (values.spec && !spec) {
    refuse(`${brief} needs a "## Test" section with one shell command, on one line, in a code fence.`);
  }
  const entry = loadIslands()[island] ?? refuse(`There is no island "${island}". See: shipyard islands`);
  if (values.officer) {
    const officer = join(REPO, 'roles', 'officers', `${values.officer}.md`);
    if (!/^[a-z0-9-]+$/.test(values.officer) || !existsSync(officer)) {
      refuse(`There is no officer rulebook "${values.officer}" in ${join(REPO, 'roles', 'officers')}.`);
    }
  }
  ensureState();
  const config = loadConfig();
  const choice = pick(loadSeats(), 'captain', { agent: values.agent });
  const terminals = backend(backendName(config));

  const ship = claimShip(island, entry.path);
  const name = `${ship}-cap`;
  const branch = `ship/${ship}`;
  const worktree = join(worktreeRoot(config), ship);
  let added = false;
  try {
    if (name.length > NAME_LIMIT) refuse(`The terminal name ${name} is longer than ${NAME_LIMIT} characters.`);
    budget(config, { act: 'launch', seat: 'captain', agent: choice.agent, ship });
    const copy = join(shipDir(ship), 'brief.md');
    copyFileSync(brief, copy);
    mkdirSync(worktreeRoot(config), { recursive: true });
    gitOut(entry.path, 'worktree', 'add', '-b', branch, worktree, `refs/heads/${entry.base}`);
    added = true;

    const facts = {
      ship, island, islandPath: entry.path, base: entry.base, branch, worktree,
      testCommand: entry.test ?? null, specTest: spec,
    };
    try {
      startTerminal(terminals, {
        ship: facts, terminal: name, cwd: worktree, choice, config, detached: true,
        sitrep: sitrepPath(ship),
        message: captainMessage(facts, {
          brief: copy, officer: values.officer,
          first: `You are the Ship Captain of ship ${ship} on island ${island}.`,
        }),
        row: {
          act: 'launch', ...facts, baseSha: gitOut(worktree, 'rev-parse', 'HEAD'),
          backend: terminals.name, officer: values.officer ?? null,
        },
      });
    } catch (error) {
      record({ act: 'launch-failed', ship, island, reason: error.message });
      throw error;
    }
  } catch (error) {
    // Undo only what this call made.
    if (added) {
      git(entry.path, 'worktree', 'remove', worktree);
      git(entry.path, 'branch', '-d', branch);
    }
    rmSync(shipDir(ship), { recursive: true, force: true });
    throw error;
  }
  console.log(`Launched ${ship}: terminal ${name} (${choice.agent}, ${terminals.name}), branch ${branch}`);
  console.log(`Watch it: shipyard read ${name}   Wait: shipyard wait ${ship}`);
}

/** Providers that wrote code on this ship. */
export function builderProviders(ship, captainBuiltNow = false) {
  const providers = new Set(ship.crew.filter((c) => c.seat === 'builder').map((c) => c.provider));
  let captain = captainBuiltNow || ship.crew.some((c) => c.captainBuilt);
  // Commits on the ship branch with no builder in the ledger: the captain wrote them.
  if (!captain && providers.size === 0) {
    const head = git(ship.islandPath, 'rev-parse', `refs/heads/${ship.branch}`);
    captain = head.code === 0 && head.stdout.trim() !== ship.baseSha;
  }
  if (captain) providers.add(ship.provider);
  return providers;
}

export function crew([shipName, id], values) {
  const brief = briefFile(values.brief);
  const seat = values.seat ?? 'builder';
  if (!SEATS.includes(seat)) throw new Usage(`--seat must be one of: ${SEATS.join(', ')}.`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Usage('<id> is a short word of a-z 0-9 -.');
  const ship = getShip(shipName);
  if (ship.state === 'docked') refuse(`${shipName} is docked.`);
  const name = `${shipName}-crew-${id}`;
  if (name.length > NAME_LIMIT) refuse(`The terminal name ${name} is longer than ${NAME_LIMIT} characters. Use a shorter id.`);
  const cwd = resolve(expandHome(values.cwd ?? ship.worktree));
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) refuse(`There is no folder ${cwd}.`);

  const config = loadConfig();
  const terminals = backend(ship.backend);
  if (terminals.alive(name)) refuse(`Terminal ${name} is already running.`);
  const avoid = seat === 'reviewer' ? builderProviders(ship, values['captain-built']) : new Set();
  const choice = pick(loadSeats(), seat, { agent: values.agent, avoid });
  budget(config, { act: 'crew', seat, agent: choice.agent, ship: shipName });

  const copy = join(shipDir(shipName), `crew-${id}-brief.md`);
  copyFileSync(brief, copy);
  const sitrep = join(shipDir(shipName), `crew-${id}-sitrep.md`);
  startTerminal(terminals, {
    ship, terminal: name, cwd, choice, config, sitrep,
    detached: process.env.SHIPYARD_TERMINAL !== `${shipName}-cap`,
    env: { SHIPYARD_CREW: id },
    message: crewMessage({
      first: `You are crew member ${id} (seat ${seat}) of ship ${shipName}.`, seat, brief: copy, cwd, sitrep,
    }),
    row: {
      act: 'crew', id, terminal: name, seat, cwd,
      ...(seat === 'reviewer' ? { independent: choice.independent } : {}),
      ...(values['captain-built'] ? { captainBuilt: true } : {}),
    },
  });
  console.log(`Started ${name}: seat ${seat}, agent ${choice.agent} (${choice.provider}). SitRep: ${sitrep}`);
  if (seat === 'reviewer' && !choice.independent) {
    console.log('Warning: this reviewer is not independent (same provider as a builder). Say so in the SitRep.');
  }
}

export function models() {
  const table = loadSeats();
  console.log('Agents:');
  for (const [name, agent] of Object.entries(table.agents)) {
    console.log(`  ${name} (${agent.provider}): ${installed(agent) ? 'found' : 'not found'}`);
  }
  console.log('Seats (order -> used now):');
  for (const [seat, order] of Object.entries(table.seats)) {
    const label = (e) => (e.model ? `${e.agent}:${e.model}` : e.agent);
    const first = order.find((e) => table.agents[e.agent] && installed(table.agents[e.agent]));
    console.log(`  ${seat}: ${order.map(label).join(', ')} -> ${first ? label(first) : 'none installed'}`);
  }
  console.log('A reviewer also skips providers that built on its ship.');
}
