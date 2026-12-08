// The notify hook: one command of yours that gets a message. It never blocks or fails the caller.
import { spawnSync } from 'node:child_process';
import { loadConfig } from './state.mjs';

/** True when the command ran and succeeded. */
export function notify(event, ship, message, { command, timeout = 10_000 } = {}) {
  let why;
  try {
    const wanted = command ?? loadConfig().notifyCommand;
    if (!wanted) return false;
    const r = spawnSync(wanted, {
      shell: true,
      input: `${message}\n`,
      // No output pipes: a child that the command leaves behind cannot hold us.
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout,
      killSignal: 'SIGKILL',
      env: { ...process.env, SHIPYARD_EVENT: event, SHIPYARD_SHIP: ship, SHIPYARD_MESSAGE: message },
    });
    // EPIPE: the command ended without reading its input. That is allowed, so its exit decides.
    const error = r.error?.code === 'EPIPE' ? undefined : r.error;
    if (r.status === 0 && !error) return true;
    why = error?.code === 'ETIMEDOUT' ? 'it took too long' : (error?.message ?? `exit ${r.status ?? r.signal}`);
  } catch (error) {
    why = error.message;
  }
  process.stderr.write(`warning: the notify command failed (${why}).\n`);
  return false;
}
