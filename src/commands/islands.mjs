import { realpathSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { branchExists, currentBranch, git, hasRef } from '../git.mjs';
import { ensureState, loadIslands, saveIslands } from '../state.mjs';
import { Usage, expandHome, refuse } from '../util.mjs';
import { prepare } from './prepare.mjs';

// Terminal names have at most 32 characters, so island names stay short.
export const ISLAND_NAME = /^[a-z0-9][a-z0-9_-]{0,19}$/;

export function add([path], values) {
  if (!values.prepare && (values.build || values.test)) throw new Usage('--build and --test need --prepare.');
  const top = git(resolve(expandHome(path)), 'rev-parse', '--show-toplevel');
  if (top.code !== 0) refuse(`${path} is not a git repository with a working tree.`);
  const root = realpathSync(top.stdout.trim());
  if (!hasRef(root, 'HEAD')) refuse(`${root} has no commit yet. Make one first.`);

  const name = values.name ?? basename(root).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+/, '').slice(0, 20);
  if (!ISLAND_NAME.test(name)) {
    refuse(`"${name}" is not a good island name: use 1 to 20 of a-z 0-9 - _ (--name).`);
  }
  const base = values.base ?? currentBranch(root);
  if (!base) refuse('The project is on no branch. Say which one with --base.');
  if (!branchExists(root, base)) refuse(`There is no local branch "${base}" in ${root}.`);

  ensureState();
  const islands = loadIslands();
  if (Object.hasOwn(islands, name)) refuse(`The name "${name}" is taken by ${islands[name].path}.`);
  const same = Object.entries(islands).find(([, i]) => i.path === root);
  if (same) refuse(`${root} is already registered as "${same[0]}".`);
  islands[name] = { path: root, base };
  saveIslands(islands);
  console.log(`Added island "${name}": ${root} (base ${base})`);
  return values.prepare ? prepare([name], values) : 0;
}

export function islands() {
  const entries = Object.entries(loadIslands());
  if (entries.length === 0) console.log('No islands yet. Add one: shipyard add <path>');
  for (const [name, island] of entries) console.log(`${name}  ${island.base}  ${island.path}`);
}
