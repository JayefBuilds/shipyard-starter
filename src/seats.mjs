// The seat table: which agent CLI fills which seat, and how to start it.
import { existsSync } from 'node:fs';
import { REPO, findOnPath, refuse } from './util.mjs';

const fill = (arg) => arg.replaceAll('{repo}', REPO);

export function installed(agent) {
  const command = agent.command.map(fill);
  if (!command[0].includes('/') && findOnPath(command[0]).length === 0) return false;
  return command.slice(1).every((a) => !a.startsWith(REPO) || existsSync(a));
}

/**
 * Pick the agent for a seat.
 * `avoid` is the set of providers that built on the ship (reviewer independence).
 */
export function pick(table, seat, { agent, avoid = new Set(), isInstalled = installed } = {}) {
  const order = table.seats[seat] ?? refuse(`There is no seat "${seat}" in seats.json.`);
  const describe = (entry) => {
    const spec = table.agents[entry.agent];
    return { agent: entry.agent, model: entry.model ?? null, provider: spec.provider, spec };
  };
  if (agent) {
    if (!table.agents[agent]) {
      refuse(`Unknown agent "${agent}". Known: ${Object.keys(table.agents).join(', ')}.`);
    }
    if (!isInstalled(table.agents[agent])) refuse(`Agent "${agent}" is not installed or not on PATH.`);
    const choice = describe(order.find((e) => e.agent === agent) ?? { agent });
    return { ...choice, independent: !avoid.has(choice.provider) };
  }
  const usable = order
    .filter((e) => table.agents[e.agent] && isInstalled(table.agents[e.agent]))
    .map(describe);
  if (usable.length === 0) {
    refuse(`No agent for seat "${seat}" is installed. Install one of: ${order.map((e) => e.agent).join(', ')}.`);
  }
  const other = usable.find((c) => !avoid.has(c.provider));
  return other ? { ...other, independent: true } : { ...usable[0], independent: false };
}

export function agentArgv(choice, message, { autonomous = false, sessionId = null } = {}) {
  const { spec, model } = choice;
  return [
    ...spec.command.map(fill),
    ...(spec.leanArgs ?? []),
    ...(model && spec.modelFlag ? [spec.modelFlag, model] : []),
    ...(autonomous ? (spec.autonomousArgs ?? []) : []),
    ...(sessionId && spec.sessionIdFlag ? [spec.sessionIdFlag, sessionId] : []),
    ...(spec.messageArgs ?? []),
    message,
  ];
}
