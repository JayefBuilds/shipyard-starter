// Herdr Core backend. `exec` is injectable so tests need no live terminal.
import { refuse, run } from '../util.mjs';

export function hcBackend(exec = run) {
  const hc = (...args) => exec('hc', args);
  const must = (what, r) => {
    if (r.code !== 0) refuse(`hc ${what} failed: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout;
  };
  const get = (name) => {
    const r = hc('get', name, '--json');
    if (r.code !== 0) return null;
    try {
      const data = JSON.parse(r.stdout);
      return data.terminal ?? data;
    } catch {
      return null;
    }
  };
  return {
    name: 'hc',
    start({ name, cwd, argv, env = {}, detached = true }) {
      const vars = Object.entries(env).map(([k, v]) => `${k}=${v}`);
      // A terminal with a parent ends when the parent ends. Only a captain's own crew gets one.
      const flags = detached ? ['--no-parent'] : [];
      must('run', hc('run', '--bg', '--name', name, '--cwd', cwd, ...flags, '--', 'env', ...vars, ...argv));
    },
    send(name, text) {
      must('send', hc('send', '--', name, text));
    },
    read(name, lines = 40) {
      return must('read', hc('read', name, '--lines', String(lines)));
    },
    alive(name) {
      return get(name)?.state === 'live';
    },
    kill(name) {
      if (this.alive(name)) must('kill', hc('kill', name));
    },
    list() {
      const data = JSON.parse(must('ls', hc('ls', '--all', '--json')));
      const seen = new Map();
      for (const t of data.terminals ?? []) {
        if (t.name) seen.set(t.name, seen.get(t.name) || t.state === 'live');
      }
      return [...seen].map(([name, alive]) => ({ name, alive }));
    },
  };
}
