// The dock gate, and the fast-forward helper for landing.
import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backend } from '../backend/index.mjs';
import { branchExists, commonDir, currentBranch, git, gitOut, isClean, isSaved } from '../git.mjs';
import { runLimited, timeLimit } from '../limited.mjs';
import { notify } from '../notify.mjs';
import { isNone } from '../sitrep.mjs';
import {
  checkShipSitrep, decisionRows, getShip, loadConfig, record, recordDecision, shipDir, sitrepPath,
  stateDir,
} from '../state.mjs';
import { refuse } from '../util.mjs';
import { savedScreen } from './terminals.mjs';

const real = (path) => (existsSync(path) ? realpathSync(path) : path);

/** Reasons why a worktree holds work that is not saved. */
function unsaved(ship, dir) {
  const reasons = [];
  if (!isClean(dir)) reasons.push(`The worktree ${dir} is not clean. Commit or move the changes.`);
  if (!isSaved(ship.islandPath, gitOut(dir, 'rev-parse', 'HEAD'), ship.base)) {
    reasons.push(`The commits in ${dir} are not merged into ${ship.base} and are on no remote branch.`);
  }
  return reasons;
}

/** Every reason to refuse the dock. Changes nothing. */
export function dockCheck(ship) {
  const file = sitrepPath(ship.ship);
  const reasons = [];
  let sitrep = null;
  if (!existsSync(file)) reasons.push(`There is no SitRep at ${file}.`);
  else {
    sitrep = checkShipSitrep(ship.ship);
    reasons.push(...sitrep.problems);
    if (sitrep.status === 'blocked') reasons.push('Status is "blocked". A blocked ship waits for the human.');
    if (sitrep.status === 'partial' && !isNone(sitrep.notDone) && sitrep.decisions.length === 0 && isNone(sitrep.next)) {
      reasons.push('Status is "partial" with Not done lines, but Decisions and Next are both empty.');
    }
  }

  if (!branchExists(ship.islandPath, ship.branch)) {
    reasons.push(`The branch ${ship.branch} is gone, so its work cannot be proved saved.`);
  } else if (!isSaved(ship.islandPath, `refs/heads/${ship.branch}`, ship.base)) {
    reasons.push(`The branch ${ship.branch} is not merged into ${ship.base} and is on no remote branch.`);
  }
  if (existsSync(ship.worktree)) reasons.push(...unsaved(ship, ship.worktree));

  // Crew that worked in other worktrees of the same project.
  const others = new Set(ship.crew.map((c) => real(c.cwd)));
  for (const dir of others) {
    if (!existsSync(dir) || dir === real(ship.worktree)) continue;
    if (commonDir(dir) !== commonDir(ship.islandPath)) continue;
    const top = real(gitOut(dir, 'rev-parse', '--show-toplevel'));
    if (top !== real(ship.islandPath) && top !== real(ship.worktree)) reasons.push(...unsaved(ship, top));
  }
  return { sitrep, reasons: [...new Set(reasons)] };
}

function register(ship, decisions) {
  const rows = decisionRows().filter((r) => r.type === 'open');
  let next = rows.length;
  for (const d of decisions) {
    if (rows.some((r) => r.ship === ship.ship && r.question === d.question)) continue;
    next += 1;
    recordDecision({ type: 'open', id: `d${next}`, ship: ship.ship, island: ship.island, ...d });
    console.log(`Registered decision d${next} (${d.class}).`);
    notify('decision', ship.ship, `${ship.ship} asks (d${next}, ${d.class}): ${d.question} Recommendation: ${d.recommendation}`);
  }
}

/** The test of a spec ship, run in its worktree. -> reasons to refuse */
async function specCheck(ship) {
  if (!ship.specTest) return [];
  if (!existsSync(ship.worktree)) return [`The worktree ${ship.worktree} is gone, so the spec test cannot run.`];
  console.log(`Running the spec test: ${ship.specTest}`);
  const log = join(shipDir(ship.ship), 'spec-test.log');
  const r = await runLimited(ship.specTest, { cwd: ship.worktree, seconds: timeLimit(loadConfig()), log });
  if (r.ok) return [];
  console.log(r.tail);
  return [`The spec test failed (${r.why}): ${ship.specTest} (output: ${log})`];
}

export async function dock([name], values) {
  const ship = getShip(name);
  if (ship.state === 'docked') refuse(`${name} is already docked.`);
  // Dock may end its own terminal and remove its own folder.
  process.on('SIGHUP', () => {});
  process.chdir(stateDir());

  const auto = Boolean(values.auto);
  const { sitrep, reasons } = dockCheck(ship);
  // Run the project's test only when nothing else stands in the way.
  if (reasons.length === 0) reasons.push(...await specCheck(ship));
  if (reasons.length) {
    record({ act: 'dock-refused', ship: name, island: ship.island, auto, status: sitrep?.status ?? null, reasons });
    // A blocked ship does not dock, but its questions must reach the human.
    if (sitrep?.status === 'blocked') register(ship, sitrep.decisions);
    refuse(`${name} stays open:\n${reasons.map((r) => `  - ${r}`).join('\n')}`);
  }

  register(ship, sitrep.decisions);

  const terminals = backend(ship.backend);
  const caller = process.env.SHIPYARD_TERMINAL;
  const cap = `${name}-cap`;
  const rank = (t) => (t === cap ? 2 : t === caller ? 1 : 0);
  const ordered = [...ship.terminals].sort((a, b) => rank(a) - rank(b));
  const known = new Set(terminals.list().map((t) => t.name));
  const end = (terminal) => {
    if (!known.has(terminal)) return;
    try {
      writeFileSync(savedScreen(name, terminal), terminals.read(terminal, 2000));
    } catch {
      // the screen is a convenience only
    }
    try {
      terminals.kill(terminal);
    } catch (error) {
      console.log(`Warning: ${error.message}`);
    }
  };
  ordered.filter((t) => rank(t) === 0).forEach(end);

  // No --force, ever: git refuses if anything is unsaved.
  if (existsSync(ship.worktree)) {
    const removed = git(ship.islandPath, 'worktree', 'remove', ship.worktree);
    if (removed.code !== 0) console.log(`Warning: kept the worktree: ${removed.stderr.trim()}`);
  }
  const deleted = git(ship.islandPath, 'branch', '-d', ship.branch);
  if (deleted.code !== 0) console.log(`Note: kept branch ${ship.branch}: ${deleted.stderr.trim().split('\n')[0]}`);

  record({ act: 'dock', ship: name, island: ship.island, status: sitrep.status, auto });
  console.log(`Docked ${name} (${sitrep.status}).`);
  notify('dock', name, `${name} is docked (${sitrep.status}). SitRep: ${sitrepPath(name)}`);
  // Last, because the captain runs this from inside its own terminal.
  ordered.filter((t) => rank(t) > 0).forEach(end);
}

export function land([name]) {
  const ship = getShip(name);
  const dir = ship.islandPath;
  if (!branchExists(dir, ship.branch)) refuse(`There is no branch ${ship.branch}.`);
  const on = currentBranch(dir);
  if (on !== ship.base) refuse(`${dir} is on "${on || 'no branch'}", not on the base branch "${ship.base}".`);
  if (!isClean(dir)) refuse(`${dir} has uncommitted changes.`);
  const merged = git(dir, 'merge', '--ff-only', ship.branch);
  if (merged.code !== 0) {
    refuse(`a fast-forward is not possible. Merge ${ship.base} into ${ship.branch} first.\n${merged.stderr.trim()}`);
  }
  const head = gitOut(dir, 'rev-parse', '--short', 'HEAD');
  record({ act: 'land', ship: name, island: ship.island, base: ship.base, head });
  console.log(`Landed ${ship.branch} on ${ship.base} at ${head}.`);
}
