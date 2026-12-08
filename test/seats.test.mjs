import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { agentArgv, pick } from '../src/seats.mjs';
import { ROOT } from './helpers.mjs';

const table = JSON.parse(readFileSync(join(ROOT, 'config', 'seats.json'), 'utf8'));
const all = { isInstalled: () => true };
const only = (provider) => ({ isInstalled: (a) => a.provider === provider });

test('a seat takes the first installed agent', () => {
  assert.equal(pick(table, 'builder', all).agent, 'claude');
  assert.equal(pick(table, 'builder', only('openai')).agent, 'codex');
  assert.throws(() => pick(table, 'builder', { isInstalled: () => false }), /No agent/);
});

test('a reviewer skips the providers that built', () => {
  const choice = pick(table, 'reviewer', { ...all, avoid: new Set(['anthropic']) });
  assert.deepEqual([choice.agent, choice.independent], ['codex', true]);
  const alone = pick(table, 'reviewer', { ...only('anthropic'), avoid: new Set(['anthropic']) });
  assert.deepEqual([alone.agent, alone.independent], ['claude', false]);
});

test('argv: model, lean start, message last, skip-permission flags only when asked', () => {
  const claude = agentArgv(pick(table, 'captain', all), 'hello');
  assert.deepEqual(claude, ['claude', '--disallowedTools', 'AskUserQuestion', '--model', 'opus', 'hello']);
  const wild = agentArgv(pick(table, 'captain', all), 'hello', { autonomous: true });
  assert.ok(wild.includes('--dangerously-skip-permissions'));
  const gemini = agentArgv(pick(table, 'captain', { ...all, agent: 'gemini' }), 'hello', { autonomous: true });
  assert.deepEqual(gemini, ['gemini', '-m', 'pro', '--yolo', '-i', 'hello']);
  const codex = agentArgv(pick(table, 'builder', { ...all, agent: 'codex' }), 'hello');
  assert.deepEqual(codex, ['codex', 'hello']);
  const toy = agentArgv(pick(table, 'captain', { ...all, agent: 'toy' }), 'hello');
  assert.deepEqual(toy, ['node', join(ROOT, 'examples', 'toy-agent.mjs'), 'hello']);
});
