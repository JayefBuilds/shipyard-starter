// launch, crew, models
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { backend, backendName } from '../backend/index.mjs';
import { tmuxSocket } from '../backend/tmux.mjs';
import { branchExists, git, gitOut } from '../git.mjs';
import { agentArgv, installed, pick } from '../seats.mjs';
import {
  ensureShim, ensureState, getShip, ledger, loadConfig, loadIslands, loadSeats, record,
  shipDir, sitrepPath, stateDir, worktreeRoot,
} from '../state.mjs';
import { REPO, Usage, expandHome, refuse, run } from '../util.mjs';

const SEATS = ['builder', 'reviewer', 'integrator', 'scout'];
const NAME_LIMIT = 32;

function briefFile(values) {
  if (!values.brief) throw new Usage('--brief <file> is required.');
  const file = resolve(expandHome(values.brief));
  if (!existsSync(file) || !statSync(file).isFile()) refuse(`There is no brief file ${file}.`);
  return file;
}

/** The optional budget hook: a non-zero exit refuses the start. */
function budget(config, { act, seat, agent, ship }) {
  if (!config.budgetCommand) return;
  const r = run(config.budgetCommand, [], {
    shell: true,
    env: { ...process.env, SHIPYARD_ACT: act, SHIPYARD_SEAT: seat, SHIPYARD_AGENT: agent, SHIPYARD_SHIP: ship },
  });
  if (r.code !== 0) {
    refuse(`the budget command said no (exit ${r.code}):\n${`${r.stdout}${r.stderr}`.trim()}`);
  }
}

function agentEnv({ ship, island, islandPath, base, worktree, terminal, sitrep }) {
  const path = [ensureShim(), ...(process.env.PATH ?? '').split(delimiter)];
  if (!path.includes(dirname(process.execPath))) path.push(dirname(process.execPath));
  return {
    SHIPYARD_SHIP: ship,
    SHIPYARD_ISLAND: island,
    SHIPYARD_HOME: stateDir(),
    SHIPYARD_SITREP: sitrep,
    SHIPYARD_WORKTREE: worktree,
    SHIPYARD_BASE: base,
    SHIPYARD_ISLAND_PATH: islandPath,
    SHIPYARD_TERMINAL: terminal,
    SHIPYARD_TMUX_SOCKET: tmuxSocket(),
    HOME: process.env.HOME ?? '',
    PATH: path.filter(Boolean).join(delimiter),
  };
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

export function launch([island], values) {
  const brief = briefFile(values);
  const entry = loadIslands()[island] ?? refuse(`There is no island "${island}". See: shipyard islands`);
  let officer = null;
  if (values.officer) {
    officer = join(REPO, 'roles', 'officers', `${values.officer}.md`);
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

    const message = [
      `You are the Ship Captain of ship ${ship} on island ${island}.`,
      `First read ${join(REPO, 'roles', 'ship-captain.md')}.`,
      officer ? `Then read your officer rulebook ${officer}.` : '',
      `Then read your brief ${copy} and carry it out.`,
      `Your worktree is ${worktree}, on branch ${branch}; the base branch is ${entry.base}.`,
      `Write your SitRep to ${sitrepPath(ship)}.`,
      `Commands: "shipyard crew ${ship} <id> --brief <file> --seat <seat>", "shipyard wait ${ship}",`,
      `"shipyard sitrep template --ship ${ship}", "shipyard sitrep check --ship ${ship}",`,
      `"shipyard land ${ship}", and as your last step "shipyard dock --auto ${ship}".`,
    ].filter(Boolean).join(' ');

    // The row goes in first: a fast agent may dock before start() returns.
    record({
      act: 'launch', ship, island, islandPath: entry.path, base: entry.base,
      baseSha: gitOut(worktree, 'rev-parse', 'HEAD'), branch, worktree, backend: terminals.name,
      agent: choice.agent, provider: choice.provider, officer: values.officer ?? null,
    });
    try {
      terminals.start({
        name, cwd: worktree, detached: true,
        argv: agentArgv(choice, message, { autonomous: config.autonomous }),
        env: agentEnv({
          ship, island, islandPath: entry.path, base: entry.base, worktree, terminal: name,
          sitrep: sitrepPath(ship),
        }),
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
  const brief = briefFile(values);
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
  const message = [
    `You are crew member ${id} (seat ${seat}) of ship ${shipName}.`,
    `First read ${join(REPO, 'roles', 'crew.md')}.`,
    seat === 'integrator' ? `Then read ${join(REPO, 'roles', 'integrator.md')}.` : '',
    `Then read your brief ${copy} and carry it out in ${cwd}.`,
    `Write your SitRep to ${sitrep}, then end your turn.`,
  ].filter(Boolean).join(' ');

  record({
    act: 'crew', ship: shipName, island: ship.island, id, terminal: name, seat, cwd,
    agent: choice.agent, provider: choice.provider,
    ...(seat === 'reviewer' ? { independent: choice.independent } : {}),
    ...(values['captain-built'] ? { captainBuilt: true } : {}),
  });
  terminals.start({
    name, cwd,
    detached: process.env.SHIPYARD_TERMINAL !== `${shipName}-cap`,
    argv: agentArgv(choice, message, { autonomous: config.autonomous }),
    env: {
      ...agentEnv({
        ship: shipName, island: ship.island, islandPath: ship.islandPath, base: ship.base,
        worktree: ship.worktree, terminal: name, sitrep,
      }),
      SHIPYARD_CREW: id,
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
