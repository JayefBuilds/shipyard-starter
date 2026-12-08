// install, uninstall, doctor
import {
  accessSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync,
  realpathSync, statSync, symlinkSync, unlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { backendName } from '../backend/index.mjs';
import { installed } from '../seats.mjs';
import {
  DEFAULT_CONFIG, ensureState, foreignState, inState, loadConfig, loadSeats, stateDir, writeJson,
} from '../state.mjs';
import { CLI, REPO, expandHome, findOnPath, refuse, run } from '../util.mjs';

const defaultBin = () => join(homedir(), '.local', 'bin');
const binDirOf = (values) => resolve(expandHome(values['bin-dir'] ?? defaultBin()));
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
};
const present = (path) => {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
};
/** True when `link` is a symlink to this checkout. */
const isOurs = (link) => Boolean(present(link)?.isSymbolicLink()) && real(link) === realpathSync(CLI);
const onPath = (dir) => (process.env.PATH ?? '').split(delimiter).some((p) => p && resolve(p) === dir);
const linksFile = () => inState('install.json');
const recordedLinks = () =>
  existsSync(linksFile()) ? JSON.parse(readFileSync(linksFile(), 'utf8')).links : [];

/** The first existing parent must be a folder. */
function folderConflict(dir) {
  let at = dir;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  return statSync(at).isDirectory() ? null : `${at} exists and is not a folder.`;
}

export function install(_, values) {
  const binDir = binDirOf(values);
  const link = join(binDir, 'shipyard');

  // Plan and check everything before the first write.
  const conflicts = [];
  const binProblem = folderConflict(binDir);
  if (binProblem) conflicts.push(binProblem);
  else if (present(link) && !isOurs(link)) {
    conflicts.push(`${link} already exists and is not this install. Move it, or use --bin-dir <other folder>.`);
  }
  const stateProblem = foreignState() ?? folderConflict(stateDir());
  if (stateProblem) conflicts.push(stateProblem);
  if (conflicts.length) {
    refuse(`nothing was written.\n${conflicts.map((c) => `  - ${c}`).join('\n')}`);
  }

  const plan = [];
  if (!present(link)) plan.push(`link ${link} -> ${CLI}`);
  if (!existsSync(inState('config.json'))) plan.push(`write ${inState('config.json')}`);
  if (!existsSync(inState('seats.json'))) plan.push(`copy the seat table to ${inState('seats.json')}`);
  if (!recordedLinks().includes(link)) plan.push(`record the link in ${linksFile()}`);

  if (plan.length === 0) console.log(`Already installed (${link}). Nothing to do.`);
  else if (values['dry-run']) console.log(`Would:\n${plan.map((p) => `  - ${p}`).join('\n')}`);
  else {
    ensureState();
    if (!existsSync(inState('config.json'))) writeJson(inState('config.json'), DEFAULT_CONFIG);
    if (!existsSync(inState('seats.json'))) copyFileSync(join(REPO, 'config', 'seats.json'), inState('seats.json'));
    mkdirSync(binDir, { recursive: true });
    if (!present(link)) symlinkSync(CLI, link);
    writeJson(linksFile(), { links: [...new Set([...recordedLinks(), link])] });
    console.log(`Installed: ${link}\nState folder: ${stateDir()}`);
  }
  if (!onPath(binDir)) console.log(`Note: ${binDir} is not on your PATH. Add it to use "shipyard" by name.`);
}

export function uninstall(_, values) {
  const links = values['bin-dir'] ? [join(binDirOf(values), 'shipyard')]
    : (recordedLinks().length ? recordedLinks() : [join(defaultBin(), 'shipyard')]);
  for (const link of links) {
    if (isOurs(link)) {
      unlinkSync(link);
      console.log(`Removed ${link}`);
    } else if (present(link)) {
      console.log(`Left ${link}: it does not point to this checkout.`);
    } else console.log(`No link at ${link}.`);
  }
  if (existsSync(linksFile()) && !foreignState()) {
    writeJson(linksFile(), { links: recordedLinks().filter((l) => present(l)) });
  }
  console.log(`The state folder stays: ${stateDir()}`);
}

export function doctor() {
  let missing = false;
  const line = (ok, text) => console.log(`${ok ? 'ok  ' : 'warn'} ${text}`);
  const need = (ok, text) => {
    if (!ok) missing = true;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  };

  need(Number(process.versions.node.split('.')[0]) >= 22,
    `Node.js ${process.versions.node} (needs 22 or newer: install a current Node.js)`);
  const git = run('git', ['--version']);
  need(git.code === 0, git.code === 0 ? git.stdout.trim() : 'git is missing: install git');

  const stateProblem = foreignState();
  let config = DEFAULT_CONFIG;
  try {
    if (!stateProblem) config = loadConfig();
  } catch (error) {
    need(false, error.message);
  }
  const terminal = backendName(config);
  need(Boolean(terminal), terminal
    ? `terminal backend: ${terminal} will be used`
    : 'no terminal backend: install tmux (or Herdr Core, "hc")');

  const { agents } = stateProblem ? { agents: {} } : loadSeats();
  for (const [name, agent] of Object.entries(agents)) {
    const found = installed(agent);
    line(found, found ? `agent ${name}: found` : `agent ${name}: not found (install its CLI to use it)`);
  }

  const mine = findOnPath('shipyard');
  const first = mine[0];
  const ours = first && real(first) === realpathSync(CLI);
  const binDirs = (stateProblem ? [] : recordedLinks()).map((l) => dirname(l));
  const wanted = binDirs.length ? binDirs : [defaultBin()];
  line(wanted.some(onPath), wanted.some(onPath)
    ? 'bin folder is on PATH'
    : `bin folder is not on PATH: add ${wanted[0]}`);
  if (first && !ours) line(false, `another "shipyard" comes first on PATH: ${first} (reorder PATH or remove it)`);
  else line(true, 'no other "shipyard" comes first on PATH');

  if (stateProblem) need(false, stateProblem);
  else {
    let at = stateDir();
    while (!existsSync(at)) at = dirname(at);
    let writable = true;
    try {
      accessSync(at, constants.W_OK);
    } catch {
      writable = false;
    }
    need(writable, writable ? `state folder is writable: ${stateDir()}` : `cannot write ${at}: fix its permissions`);
  }
  return missing ? 1 : 0;
}
