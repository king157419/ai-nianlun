import test from 'node:test';
import assert from 'node:assert';
import { modelKey } from '../src/core/model.js';
import { addEvent, mergeShard, newShard } from '../src/core/shard.js';
import { makeClock } from '../src/core/time.js';
import { buildStats } from '../src/core/stats.js';
import { priceOf } from '../src/core/price.js';

// 下面这些写法都是 2026-12 在本机真实日志里见到的（Antigravity、Claude Code、Kimi Code、Codex）
const SAME = {
  'gemini-4-neon': ['gemini-4-neon-low', 'gemini-4-neon-medium', 'gemini-4-neon-high', 'gemini-4-neon-xhigh', 'orchestrator-neon'],
  'gemini-4-hydrogen': ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh', 'gemini-4-hydrogen-tiered', 'gemini-4-hydrogen-orchestrator'],
  'gemini-4-carbon': ['gemini-4-carbon-low', 'gemini-4-carbon-medium', 'gemini-4-carbon-high', 'orchestrator-carbon', 'gemini-pro-orchestrator', 'orchestrator'],
  'gemini-3.8-flash': ['gemini-3.8-flash-high'],
  'claude-opus-5-5': ['claude-opus-5-5', 'claude-opus-5.5-high', 'claude-opus-5-5[1m]', 'anthropic/claude-opus-5-5', 'claude-opus-5-5-thinking', 'Claude Opus 5.5 (High)'],
  'claude-sonnet-5-5': ['claude-sonnet-5.5-medium', 'claude-sonnet-5-5'],
  'glm-52': ['glm-52-short'],
  k3: ['k3-256k'],
};
// 不同的模型或不同的价钱：不能合
const KEEP = ['gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna', 'gpt-5.6-terra', 'gpt-5.5-pro', 'gpt-5.3-codex', 'codex-auto-review', 'deepseek-v4-flash-free', 'deepseek-flash', 'hy4-free', 'kimi-k3.1-pro', 'claude-opus-5', 'claude-fable-5-1', 'claude-haiku-4-5', 'minimax-m3', 'deepseek-v4-pro', 'gpt-5.5', 'qwen3-max', 'gpt-5.1-codex-max'];

test('模型名归一：思考强度、上下文长度、编排模式的变体合成同一个', () => {
  for (const [want, list] of Object.entries(SAME)) for (const n of list) assert.strictEqual(modelKey(n), want, n);
  assert.strictEqual(modelKey(''), '');
  assert.strictEqual(modelKey(null), '');
});

test('模型名归一：不同档位、不同价钱的模型不合', () => {
  for (const n of KEEP) assert.strictEqual(modelKey(n), n, n);
  assert.strictEqual(new Set(KEEP.map(modelKey)).size, KEEP.length);
});

test('归一后的名字仍然认得出价钱', () => {
  for (const want of ['gemini-4-neon', 'gemini-4-carbon', 'claude-opus-5-5', 'k3']) assert.ok(priceOf(want), want);
});

test('统计里只剩一个：不同思考强度的回复、两家工具的同一个模型合在一起', () => {
  const clock = makeClock('Asia/Shanghai');
  const t = Date.UTC(2026, 4, 1, 4);
  const a = newShard('antigravity');
  addEvent(a, { k: 'a', t, sid: 's', model: 'gemini-4-neon-high', out: 10, in: 100 }, clock, 2026);
  addEvent(a, { k: 'a', t: t + 1000, sid: 's', model: 'gemini-4-neon-xhigh', out: 20, in: 200 }, clock, 2026);
  addEvent(a, { k: 'a', t: t + 2000, sid: 's', model: 'claude-opus-5.5-high', out: 5, in: 50 }, clock, 2026);
  const b = newShard('claude');
  addEvent(b, { k: 'a', t: t + 3000, sid: 'x', model: 'claude-opus-5-5', out: 7, in: 70 }, clock, 2026);
  mergeShard(a, b);
  const S = buildStats(a, { year: 2026, name: 'x' });
  const names = S.models.map((m) => m.name).sort();
  assert.deepStrictEqual(names, ['claude-opus-5-5', 'gemini-4-neon']);
  const neon = S.models.find((m) => m.name === 'gemini-4-neon');
  assert.strictEqual(neon.a, 2);
  assert.strictEqual(neon.out, 30);
  assert.strictEqual(S.models.find((m) => m.name === 'claude-opus-5-5').out, 12);
});
