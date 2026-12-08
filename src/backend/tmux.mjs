// tmux backend: one detached session per terminal, on a private socket.
import { refuse, run } from '../util.mjs';

export const tmuxSocket = () => process.env.SHIPYARD_TMUX_SOCKET || 'shipyard';

// tmux reads a trailing ";" in an argument as the end of its command.
const literal = (arg) => (arg.endsWith(';') ? `${arg.slice(0, -1)}\\;` : arg);

export function tmuxBackend(exec = run) {
  const tmux = (...args) => exec('tmux', ['-u', '-L', tmuxSocket(), ...args]);
  const must = (what, r) => {
    if (r.code !== 0) refuse(`tmux ${what} failed: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout;
  };
  const target = (name) => `=${name}:`;
  const exists = (name) => tmux('has-session', '-t', `=${name}`).code === 0;
  const alive = (name) => {
    const r = tmux('list-panes', '-t', target(name), '-F', '#{pane_dead}');
    return r.code === 0 && r.stdout.trim().startsWith('0');
  };
  return {
    name: 'tmux',
    start({ name, cwd, argv, env = {} }) {
      if (exists(name)) {
        if (alive(name)) refuse(`Terminal ${name} is already running.`);
        tmux('kill-session', '-t', `=${name}`);
      }
      const vars = Object.entries(env).flatMap(([k, v]) => ['-e', literal(`${k}=${v}`)]);
      // One tmux call, so remain-on-exit is set before a short program can end.
      const create = () => tmux(
        'new-session', '-d', '-s', name, '-c', cwd, '-x', '200', '-y', '50', ...vars,
        // tmux replaces PATH with the caller's own, so env sets it again.
        'env', ...(env.PATH ? [literal(`PATH=${env.PATH}`)] : []), ...argv.map(literal),
        ';', 'set-option', '-w', '-t', target(name), 'remain-on-exit', 'on',
      );
      let made = create();
      // After the last session ends, the old server needs a moment to leave.
      if (/server exited|lost server/.test(made.stderr)) made = create();
      must('new-session', made);
    },
    send(name, text) {
      if (!alive(name)) refuse(`Terminal ${name} is not running.`);
      must('send-keys', tmux('send-keys', '-t', target(name), '-l', '--', literal(text)));
      must('send-keys', tmux('send-keys', '-t', target(name), 'Enter'));
    },
    read(name, lines = 40) {
      const out = must('capture-pane', tmux('capture-pane', '-p', '-t', target(name), '-S', `-${lines}`));
      return `${out.trimEnd().split('\n').slice(-lines).join('\n')}\n`;
    },
    alive,
    kill(name) {
      if (exists(name)) must('kill-session', tmux('kill-session', '-t', `=${name}`));
    },
    list() {
      const r = tmux('list-panes', '-a', '-F', '#{session_name} #{pane_dead}');
      if (r.code !== 0) return [];
      return r.stdout.trim().split('\n').filter(Boolean).map((line) => {
        const [name, dead] = line.split(' ');
        return { name, alive: dead === '0' };
      });
    },
  };
}
