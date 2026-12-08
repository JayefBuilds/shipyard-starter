// Starting an agent in a terminal: the part that launch, crew and a handoff share.
import { randomUUID } from 'node:crypto';
import { delimiter, dirname, join } from 'node:path';
import { tmuxSocket } from './backend/tmux.mjs';
import { agentArgv } from './seats.mjs';
import { ensureShim, record, sitrepPath, stateDir } from './state.mjs';
import { REPO, refuse, run } from './util.mjs';

/** The optional budget hook: a non-zero exit refuses the start. */
export function budget(config, { act, seat, agent, ship }) {
  if (!config.budgetCommand) return;
  const r = run(config.budgetCommand, [], {
    shell: true,
    env: { ...process.env, SHIPYARD_ACT: act, SHIPYARD_SEAT: seat, SHIPYARD_AGENT: agent, SHIPYARD_SHIP: ship },
  });
  if (r.code !== 0) {
    refuse(`the budget command said no (exit ${r.code}):\n${`${r.stdout}${r.stderr}`.trim()}`);
  }
}

function agentEnv({ ship, terminal, sitrep }) {
  const path = [ensureShim(), ...(process.env.PATH ?? '').split(delimiter)];
  if (!path.includes(dirname(process.execPath))) path.push(dirname(process.execPath));
  return {
    SHIPYARD_SHIP: ship.ship,
    SHIPYARD_ISLAND: ship.island,
    SHIPYARD_HOME: stateDir(),
    SHIPYARD_SITREP: sitrep,
    SHIPYARD_WORKTREE: ship.worktree,
    SHIPYARD_BASE: ship.base,
    SHIPYARD_ISLAND_PATH: ship.islandPath,
    SHIPYARD_TERMINAL: terminal,
    SHIPYARD_TMUX_SOCKET: tmuxSocket(),
    HOME: process.env.HOME ?? '',
    PATH: path.filter(Boolean).join(delimiter),
  };
}

export function captainMessage(ship, { brief, officer, first }) {
  const name = ship.ship;
  return [
    first,
    `First read ${join(REPO, 'roles', 'ship-captain.md')}.`,
    officer ? `Then read your officer rulebook ${join(REPO, 'roles', 'officers', `${officer}.md`)}.` : '',
    `Then read your brief ${brief} and carry it out.`,
    `Your worktree is ${ship.worktree}, on branch ${ship.branch}; the base branch is ${ship.base}.`,
    ship.testCommand ? `The test command of this project is: ${ship.testCommand}` : '',
    ship.specTest
      ? `This is a spec ship: build it alone, without crew. Then run this test and quote its output in Evidence: ${ship.specTest} . Dock runs it again and refuses if it fails.`
      : '',
    `Write your SitRep to ${sitrepPath(name)}.`,
    `Commands: "shipyard crew ${name} <id> --brief <file> --seat <seat>", "shipyard wait ${name}",`,
    `"shipyard sitrep template --ship ${name}", "shipyard sitrep check --ship ${name}",`,
    `"shipyard land ${name}", and as your last step "shipyard dock --auto ${name}".`,
  ].filter(Boolean).join(' ');
}

export function crewMessage({ first, seat, brief, cwd, sitrep, then }) {
  return [
    first,
    `First read ${join(REPO, 'roles', 'crew.md')}.`,
    seat === 'integrator' ? `Then read ${join(REPO, 'roles', 'integrator.md')}.` : '',
    `Then read your brief ${brief} and carry it out in ${cwd}.`,
    then ?? '',
    `Write your SitRep to ${sitrep}, then end your turn.`,
  ].filter(Boolean).join(' ');
}

/** Write the ledger row, then start the agent. `row` holds what is special about this start. */
export function startTerminal(terminals, { ship, terminal, cwd, choice, message, config, sitrep, detached, env = {}, row }) {
  // A known session id lets us find the transcript later.
  const sessionId = choice.spec.sessionIdFlag ? randomUUID() : null;
  // The row goes in first: a fast agent may dock before start() returns.
  record({
    ...row, ship: ship.ship, island: ship.island, agent: choice.agent, model: choice.model,
    provider: choice.provider, ...(sessionId ? { sessionId } : {}),
  });
  terminals.start({
    name: terminal, cwd, detached,
    argv: agentArgv(choice, message, { autonomous: config.autonomous, sessionId }),
    env: { ...agentEnv({ ship, terminal, sitrep }), ...env },
  });
}
