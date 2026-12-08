// Context size and token use, read from the files that the agent CLI writes itself.
// Only claude and codex can be read. A missing or broken file is "no reading", never an error.
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

const NONE = 'no context reading';
const AMBIGUOUS = 'no context reading (no single rollout file fits)';

const claudeDir = () => process.env.SHIPYARD_CLAUDE_PROJECTS || join(homedir(), '.claude', 'projects');
const codexDir = () => process.env.SHIPYARD_CODEX_SESSIONS || join(homedir(), '.codex', 'sessions');

const list = (dir) => {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
};
/** The path without symlinks. A removed folder keeps its name under its resolved parent. */
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return dirname(path) === path ? path : join(real(dirname(path)), basename(path));
  }
};

/** The JSON rows of a file. Broken lines are skipped; a broken file has no rows. */
function rows(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').flatMap((line) => {
      try {
        const row = JSON.parse(line);
        return row && typeof row === 'object' ? [row] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function firstRow(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const chunk = Buffer.alloc(64 * 1024);
    let text = '';
    while (!text.includes('\n') && text.length < 4 * 1024 * 1024) {
      const n = readSync(fd, chunk, 0, chunk.length, null);
      if (n === 0) break;
      text += chunk.toString('utf8', 0, n);
    }
    return JSON.parse(text.split('\n')[0]);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function claudeFile(session) {
  if (!/^[0-9a-f-]{36}$/i.test(session.sessionId ?? '')) return null;
  const name = `${session.sessionId}.jsonl`;
  const dir = list(claudeDir()).find((d) => existsSync(join(claudeDir(), d, name)));
  return dir ? join(claudeDir(), dir, name) : null;
}

/** Rollout files that started in this folder, after this terminal and before the next one. */
function codexFiles(session) {
  const from = Date.parse(session.at);
  const to = session.end ? Date.parse(session.end) : Infinity;
  // The day folders use local time, so look one day earlier too.
  const day = new Date(from - 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
  const cwd = real(session.cwd);
  const found = [];
  for (const y of list(codexDir())) {
    for (const m of list(join(codexDir(), y))) {
      for (const d of list(join(codexDir(), y, m))) {
        if (`${y}${m}${d}` < day) continue;
        for (const name of list(join(codexDir(), y, m, d))) {
          if (!name.startsWith('rollout-') || !name.endsWith('.jsonl')) continue;
          const file = join(codexDir(), y, m, d, name);
          const meta = firstRow(file);
          if (meta?.type !== 'session_meta' || !meta.payload?.cwd) continue;
          const started = Date.parse(meta.payload.timestamp ?? meta.timestamp);
          const here = meta.payload.cwd === session.cwd || real(meta.payload.cwd) === cwd;
          if (here && started >= from && started < to) found.push(file);
        }
      }
    }
  }
  return found;
}

const tokenCounts = (file) =>
  rows(file).filter((r) => r.payload?.type === 'token_count' && r.payload.info).map((r) => r.payload.info);
const sizeOf = (u) =>
  (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);

/** `session` is a start of a terminal in the ledger. -> { tokens } or { tokens: null, note } */
export function readContext(session) {
  try {
    if (session?.agent === 'claude') {
      const file = claudeFile(session);
      // The last real answer. Error rows have a usage of zero.
      const last = file && rows(file).findLast((r) => r.type === 'assistant' && !r.isSidechain
        && r.message?.usage && sizeOf(r.message.usage) > 0);
      if (last) return { tokens: sizeOf(last.message.usage) };
    }
    if (session?.agent === 'codex') {
      const files = codexFiles(session);
      if (files.length !== 1) return { tokens: null, note: AMBIGUOUS };
      const tokens = tokenCounts(files[0]).findLast((i) => i.last_token_usage)?.last_token_usage.input_tokens;
      if (tokens > 0) return { tokens };
    }
  } catch {
    // a file that cannot be understood
  }
  return { tokens: null, note: NONE };
}

function claudeUsage(session) {
  const file = claudeFile(session);
  if (!file) return null;
  const subagents = join(file.slice(0, -'.jsonl'.length), 'subagents');
  const files = [file, ...list(subagents).filter((n) => n.endsWith('.jsonl')).map((n) => join(subagents, n))];
  // One answer can fill several rows: count each message id once, with its last usage.
  const messages = new Map();
  for (const row of files.flatMap(rows)) {
    if (row.type !== 'assistant' || !row.message?.usage) continue;
    messages.set(row.message.id ?? row.uuid ?? messages.size, row.message.usage);
  }
  if (messages.size === 0) return null;
  const total = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  for (const u of messages.values()) {
    total.input += u.input_tokens || 0;
    total.cacheRead += u.cache_read_input_tokens || 0;
    total.cacheWrite += u.cache_creation_input_tokens || 0;
    total.output += u.output_tokens || 0;
  }
  return total;
}

function codexUsage(session) {
  const files = codexFiles(session);
  const u = files.length === 1 && tokenCounts(files[0]).findLast((i) => i.total_token_usage)?.total_token_usage;
  if (!u) return null;
  // Codex counts cached tokens inside input_tokens. Take them out.
  const cacheRead = u.cached_input_tokens || 0;
  const cacheWrite = u.cache_write_input_tokens || 0;
  return {
    input: Math.max(0, (u.input_tokens || 0) - cacheRead - cacheWrite),
    cacheRead, cacheWrite, output: u.output_tokens || 0,
  };
}

/** All tokens of one start of a terminal, or null. */
export function readUsage(session) {
  try {
    if (session.agent === 'claude') return claudeUsage(session);
    if (session.agent === 'codex') return codexUsage(session);
  } catch {
    // a file that cannot be understood
  }
  return null;
}

export function short(n) {
  if (n < 1000) return String(n);
  return n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`;
}
