// One interface for persistent terminals:
//   start({ name, cwd, argv, env, detached }), send(name, text), read(name, lines),
//   alive(name), kill(name), list() -> [{ name, alive }]
import { findOnPath, refuse } from '../util.mjs';
import { hcBackend } from './hc.mjs';
import { tmuxBackend } from './tmux.mjs';

export function backendName(config) {
  const wanted = config.backend ?? 'auto';
  if (!['auto', 'hc', 'tmux'].includes(wanted)) {
    refuse(`config.json "backend" must be auto, hc or tmux, not "${wanted}".`);
  }
  const pick = wanted === 'auto' ? ['hc', 'tmux'].find((n) => findOnPath(n).length) : wanted;
  return pick && findOnPath(pick).length ? pick : null;
}

export function backend(name) {
  if (name === 'hc') return hcBackend();
  if (name === 'tmux') return tmuxBackend();
  return refuse('No terminal backend found. Install tmux (or Herdr Core, "hc"). See: shipyard doctor');
}
