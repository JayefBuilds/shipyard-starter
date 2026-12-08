import { realpathSync } from 'node:fs';
import { refuse, run } from './util.mjs';

export const git = (dir, ...args) => run('git', ['-C', dir, ...args]);

export function gitOut(dir, ...args) {
  const r = git(dir, ...args);
  if (r.code !== 0) refuse(`git ${args.join(' ')} failed in ${dir}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

export const hasRef = (dir, ref) => git(dir, 'rev-parse', '--verify', '--quiet', ref).code === 0;
export const branchExists = (dir, branch) => hasRef(dir, `refs/heads/${branch}`);
export const currentBranch = (dir) => git(dir, 'symbolic-ref', '--short', '-q', 'HEAD').stdout.trim();

export function isClean(dir) {
  return gitOut(dir, 'status', '--porcelain', '--untracked-files=normal') === '';
}

/** True when `commit` is on the base branch or on any remote branch. */
export function isSaved(dir, commit, base) {
  if (git(dir, 'merge-base', '--is-ancestor', commit, `refs/heads/${base}`).code === 0) return true;
  const remote = git(dir, 'branch', '-r', '--contains', commit);
  return remote.code === 0 && remote.stdout.trim() !== '';
}

export function commonDir(dir) {
  const r = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  return r.code === 0 ? realpathSync(r.stdout.trim()) : null;
}
