import { parseArgs } from 'node:util';
import { Refusal, Usage } from './util.mjs';
import { doctor, install, uninstall } from './commands/setup.mjs';
import { add, islands } from './commands/islands.mjs';
import { crew, launch, models } from './commands/launch.mjs';
import { kill, ls, read, send, status, wait } from './commands/terminals.mjs';
import { dock, land } from './commands/dock.mjs';
import { meter } from './commands/meter.mjs';
import { patrol } from './commands/patrol.mjs';
import { prepare } from './commands/prepare.mjs';
import { decide, log, needs, sitrep } from './commands/records.mjs';

const flag = { type: 'boolean' };
const value = { type: 'string' };

// name -> [handler, usage, plain words, example, options, positional count [min, max]]
export const COMMANDS = {
  install: [install, 'install [--bin-dir <dir>] [--dry-run]',
    'Link "shipyard" into a bin folder and make the state folder. Refuses on any conflict.',
    'shipyard install --dry-run', { 'bin-dir': value, 'dry-run': flag }, [0, 0]],
  uninstall: [uninstall, 'uninstall [--bin-dir <dir>]',
    'Remove the link that install made. The state folder stays.',
    'shipyard uninstall', { 'bin-dir': value }, [0, 0]],
  doctor: [doctor, 'doctor', 'Check what this machine has, and say how to fix what is missing.',
    'shipyard doctor', {}, [0, 0]],
  add: [add, 'add <path> [--name <island>] [--base <branch>] [--prepare [--build <cmd>] [--test <cmd>]]',
    'Register a git project (an "island"). Writes nothing into its working tree. --prepare: see "prepare".',
    'shipyard add ~/code/my-app --name app --prepare',
    { name: value, base: value, prepare: flag, build: value, test: value }, [1, 1]],
  prepare: [prepare, 'prepare <island> [--build <cmd>] [--test <cmd>]',
    'Record the build and test commands and run them in a fresh worktree. Adds AGENTS.md on a branch if there is none.',
    'shipyard prepare app --test "npm ci && npm test"', { build: value, test: value }, [1, 1]],
  islands: [islands, 'islands', 'List the registered projects.', 'shipyard islands', {}, [0, 0]],
  launch: [launch, 'launch <island> (--brief <file> | --spec <file>) [--agent <name>] [--officer <name>]',
    'Start a ship: a worktree, a branch and a captain terminal that reads the brief. --spec: the captain works alone and dock runs the "## Test" command.',
    'shipyard launch app --brief brief.md', { brief: value, spec: value, agent: value, officer: value }, [1, 1]],
  crew: [crew, 'crew <ship> <id> --brief <file> [--seat builder|reviewer|integrator|scout] [--agent <name>] [--cwd <dir>] [--captain-built]',
    'Start a crew member in its own terminal. --captain-built says the captain wrote code too.',
    'shipyard crew app-1 rev --brief review.md --seat reviewer',
    { brief: value, seat: value, agent: value, cwd: value, 'captain-built': flag }, [2, 2]],
  ls: [ls, 'ls [--all]', 'List ships and their live terminals. --all adds docked ships.',
    'shipyard ls --all', { all: flag }, [0, 0]],
  status: [status, 'status <ship>', 'Show one ship: branch, worktree, terminals, SitRep.',
    'shipyard status app-1', {}, [1, 1]],
  read: [read, 'read <terminal> [--lines N]', 'Print the screen of a terminal.',
    'shipyard read app-1-cap --lines 100', { lines: value }, [1, 1]],
  send: [send, 'send <terminal> <text>', 'Type text into a terminal and press Enter.',
    'shipyard send app-1-cap "continue"', {}, [2, Infinity]],
  kill: [kill, 'kill <terminal>', 'End a terminal.', 'shipyard kill app-1-crew-rev', {}, [1, 1]],
  wait: [wait, 'wait <ship> [--timeout <seconds>]',
    'Wait until the ship is docked or all its terminals ended (default 3600 s).',
    'shipyard wait app-1 --timeout 600', { timeout: value }, [1, 1]],
  sitrep: [sitrep, 'sitrep template|check (--ship <ship> | --file <path>)',
    'Print a SitRep template, or check a SitRep file against the contract.',
    'shipyard sitrep check --ship app-1', { ship: value, file: value }, [1, 1]],
  dock: [dock, 'dock <ship> [--auto]',
    'Close a ship, only if its SitRep passes and its work is saved. --auto: the captain calls it.',
    'shipyard dock app-1', { auto: flag }, [1, 1]],
  land: [land, 'land <ship>', 'Fast-forward the base branch of the project to the ship branch.',
    'shipyard land app-1', {}, [1, 1]],
  patrol: [patrol, 'patrol [--max-age <hours>] [--dry-run]',
    'Report ships that need attention, notify, and hand over full contexts. --dry-run only prints.',
    'shipyard patrol --dry-run', { 'max-age': value, 'dry-run': flag }, [0, 0]],
  meter: [meter, 'meter [<ship>]', 'Show tokens per ship and seat, and cost if you wrote prices.json.',
    'shipyard meter app-1', {}, [0, 1]],
  needs: [needs, 'needs', 'List the decisions that wait for you.', 'shipyard needs', {}, [0, 0]],
  decide: [decide, 'decide <id> <answer>', 'Answer a decision and close it.',
    'shipyard decide d1 "Use the second option"', {}, [2, Infinity]],
  log: [log, 'log [<island>]', 'Print the ledger, newest last.', 'shipyard log app', {}, [0, 1]],
  models: [models, 'models', 'Show the seat table and which agent each seat would use now.',
    'shipyard models', {}, [0, 0]],
};

const help = ([, usage, words, example]) => `Usage: shipyard ${usage}\n\n${words}\n\nExample: ${example}`;

const overview = () => [
  'Usage: shipyard <command> [options]',
  '',
  ...Object.values(COMMANDS).map(([, usage, words]) => `  ${usage}\n      ${words}`),
  '',
  'Each command has --help.',
].join('\n');

export async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === '--help' || name === '-h' || name === 'help') {
    console.log(overview());
    return name ? 0 : 2;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!command) {
    console.error(`Unknown command "${name}". See: shipyard --help`);
    return 2;
  }
  const [handler, , , , options, [min, max]] = command;
  try {
    let parsed;
    try {
      parsed = parseArgs({
        args: rest, allowPositionals: true,
        options: { ...options, help: { type: 'boolean', short: 'h' } },
      });
    } catch (error) {
      throw new Usage(error.message);
    }
    const { values, positionals } = parsed;
    if (values.help) {
      console.log(help(command));
      return 0;
    }
    if (positionals.length < min || positionals.length > max) throw new Usage('Wrong number of arguments.');
    return (await handler(positionals, values)) ?? 0;
  } catch (error) {
    if (error instanceof Usage) {
      console.error(`${error.message}\n\n${help(command)}`);
      return 2;
    }
    console.error(error instanceof Refusal ? `Refused: ${error.message}` : `Failed: ${error.stack}`);
    return 1;
  }
}
