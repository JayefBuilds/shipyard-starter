// The context handoff: ask a full agent to write down where it is, then start a fresh one from that.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { notify } from './notify.mjs';
import { pick } from './seats.mjs';
import { sections } from './sitrep.mjs';
import { budget, captainMessage, crewMessage, startTerminal } from './start.mjs';
import { ledger, loadSeats, record, shipDir, sitrepPath } from './state.mjs';

export const HEADINGS = ['Goal', 'Done', 'Left to do', 'Files touched', 'Branch and last commit', 'Checks run', 'Next step'];

/** Complete: every heading is there and the last one has text. A half-written file waits. */
function complete(file) {
  if (!existsSync(file)) return false;
  const found = sections(readFileSync(file, 'utf8'));
  return HEADINGS.every((h) => found.some((s) => s.name === h))
    && found.find((s) => s.name === 'Next step').lines.length > 0;
}

function ask({ ship, session, terminals }) {
  const { terminal } = session;
  const n = ledger().filter((r) => r.act === 'handoff-asked' && r.terminal === terminal).length + 1;
  const dir = join(shipDir(ship.ship), 'handoff');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${terminal}-${n}.md`);
  terminals.send(terminal, `Your context is nearly full. Write a handoff file at ${file} with these "## " headings: ${HEADINGS.join(', ')}. Then stop work. A fresh agent will continue from that file.`);
  record({ act: 'handoff-asked', ship: ship.ship, island: ship.island, terminal, file });
  console.log(`Asked ${terminal} for a handoff file: ${file}`);
}

function replace({ ship, session, terminals, config, file }) {
  const { terminal, seat, cwd } = session;
  // Everything that can refuse comes before the old agent is ended.
  const choice = pick(loadSeats(), seat, { agent: session.agent });
  if (session.model) choice.model = session.model;
  budget(config, { act: 'handoff', seat, agent: choice.agent, ship: ship.ship });
  if (!existsSync(cwd)) throw new Error(`there is no folder ${cwd}`);

  const first = `You are the new ${terminal} of ship ${ship.ship}. You replace an earlier agent that stopped because its context was full.`;
  const then = `Then read the handoff file ${file} and continue from its "Next step".`;
  const captain = seat === 'captain';
  const id = terminal.slice(`${ship.ship}-crew-`.length);
  const sitrep = captain ? sitrepPath(ship.ship) : join(shipDir(ship.ship), `crew-${id}-sitrep.md`);
  const message = captain
    ? `${captainMessage(ship, { brief: join(shipDir(ship.ship), 'brief.md'), officer: ship.officer, first })} ${then}`
    : crewMessage({ first, seat, brief: join(shipDir(ship.ship), `crew-${id}-brief.md`), cwd, sitrep, then });

  try {
    writeFileSync(file.replace(/\.md$/, '.screen.txt'), terminals.read(terminal, 2000));
  } catch {
    // the screen is a convenience only
  }
  terminals.kill(terminal);
  try {
    startTerminal(terminals, {
      ship, terminal, cwd, choice, message, config, sitrep, detached: true,
      env: captain ? {} : { SHIPYARD_CREW: id },
      row: { act: 'handoff', terminal, seat, cwd, file },
    });
  } catch (error) {
    notify('patrol', ship.ship, `${ship.ship}: ${terminal} was ended for a handoff, but its replacement did not start. Handoff: ${file}`);
    throw error;
  }
  const done = `${ship.ship}: ${terminal} was replaced by a fresh ${choice.agent} agent. Handoff: ${file}`;
  console.log(done);
  notify('patrol', ship.ship, done);
}

/**
 * One step of the cycle for one live terminal. -> true when the agent was replaced.
 * A failure is a warning, never a failed patrol.
 */
export function handOff({ ship, session, terminals, config, busy, live }) {
  const { terminal } = session;
  const asked = ship.asked.get(terminal);
  try {
    if (!asked) {
      if (!busy) ask({ ship, session, terminals });
    } else if (complete(asked.file)) {
      // Under hc a captain's crew ends with the captain, so wait for the crew first.
      if (terminals.name === 'hc' && session.seat === 'captain' && live.length > 1) {
        console.log(`${terminal} will be replaced after its crew ends.`);
      } else {
        replace({ ship, session, terminals, config, file: asked.file });
        return true;
      }
    }
  } catch (error) {
    process.stderr.write(`warning: handoff of ${terminal} failed: ${error.message}\n`);
  }
  return false;
}
