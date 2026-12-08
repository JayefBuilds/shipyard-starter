import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hcBackend } from '../src/backend/hc.mjs';
import { tmuxBackend } from '../src/backend/tmux.mjs';

function fake(answers = {}) {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    return { code: 0, stdout: '', stderr: '', ...answers[args.find((a) => a in answers)] };
  };
  return { calls, exec };
}

test('hc: start wraps the env and leaves no parent unless asked', () => {
  const { calls, exec } = fake();
  const hc = hcBackend(exec);
  hc.start({ name: 'a-1-cap', cwd: '/w', argv: ['agent', 'go'], env: { K: 'v w' } });
  hc.start({ name: 'a-1-crew-x', cwd: '/w', argv: ['agent'], detached: false });
  hc.send('a-1-cap', '-n');
  assert.deepEqual(calls[0], [
    'hc', 'run', '--bg', '--name', 'a-1-cap', '--cwd', '/w', '--no-parent', '--', 'env', 'K=v w', 'agent', 'go',
  ]);
  assert.ok(!calls[1].includes('--no-parent'));
  assert.deepEqual(calls[2], ['hc', 'send', '--', 'a-1-cap', '-n']);
});

test('hc: alive and list read the state; kill skips an ended terminal', () => {
  const { calls, exec } = fake({
    get: { stdout: '{"state":"finished"}' },
    ls: { stdout: '{"terminals":[{"name":"a","state":"finished"},{"name":"a","state":"live"},{"state":"live"}]}' },
  });
  const hc = hcBackend(exec);
  assert.equal(hc.alive('a'), false);
  hc.kill('a');
  assert.ok(!calls.some((c) => c[1] === 'kill'));
  assert.deepEqual(hc.list(), [{ name: 'a', alive: true }]);
});

test('a failed backend call is a refusal with its reason', () => {
  const { exec } = fake({ run: { code: 1, stderr: 'name taken' } });
  assert.throws(() => hcBackend(exec).start({ name: 'a', cwd: '/', argv: ['x'] }), /name taken/);
});

test('tmux: a trailing semicolon stays text', () => {
  const { calls, exec } = fake({ 'has-session': { code: 1 } });
  tmuxBackend(exec).start({ name: 'a', cwd: '/', argv: ['echo', 'x;'], env: { PATH: '/bin' } });
  const start = calls.find((c) => c.includes('new-session'));
  assert.ok(start.includes('x\\;'));
  assert.ok(start.includes('PATH=/bin'));
});
