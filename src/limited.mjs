// Run one shell command of a project, with a time limit that also ends its children.
import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';

export const timeLimit = (config) => Number(config.commandTimeoutSeconds) || 600;

/** -> { ok, why, tail }. The whole output goes to the file `log`. */
export async function runLimited(command, { cwd, seconds, log }) {
  const out = openSync(log, 'w');
  const child = spawn(command, { cwd, shell: true, detached: true, stdio: ['ignore', out, out] });
  const end = () => {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  };
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    end();
  }, seconds * 1000);
  const stop = () => {
    end();
    process.exit(130);
  };
  process.once('SIGINT', stop);
  const code = await new Promise((done) => {
    child.on('error', () => done(127));
    child.on('close', (status, signal) => done(status ?? signal));
  });
  clearTimeout(timer);
  process.off('SIGINT', stop);
  closeSync(out);
  const why = late ? `timed out after ${seconds} s` : `exit ${code}`;
  const tail = readFileSync(log, 'utf8').trimEnd().split('\n').slice(-20).join('\n');
  return { ok: !late && code === 0, why, tail };
}
