import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { candidates, costOf, priceOf, usdOf, USD_CNY } from '../src/core/price.js';
import { CCSWITCH_ROWS } from '../src/core/prices-ccswitch.js';
import { loadUserPrices } from '../src/node/prices.js';
import codex from '../src/sources/codex.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≠ ${b}`);
const pick = (p) => p && { i: p.i, o: p.o, cr: p.cr, cw: p.cw };

test('CC Switch 价格表：完整抄录、没有坏行', () => {
  assert.strictEqual(CCSWITCH_ROWS.length, 245);
  const ids = new Set();
  for (const r of CCSWITCH_ROWS) {
    assert.strictEqual(r.length, 6, r[0]);
    assert.ok(typeof r[0] === 'string' && r[0] && typeof r[1] === 'string', r[0]);
    for (const v of r.slice(2)) assert.ok(Number.isFinite(v) && v >= 0, r[0]);
    ids.add(r[0].toLowerCase());
  }
  assert.strictEqual(ids.size, CCSWITCH_ROWS.length);
  for (const id of ['deepseek-v4-pro', 'kimi-k3', 'minimax-m3', 'glm-5.2', 'qwen3-max', 'gemini-4-hydrogen']) assert.ok(ids.has(id), id);
});

test('模型名匹配：照 CC Switch 的候选名规则', () => {
  // 精确
  assert.strictEqual(priceOf('gpt-6.2-sol').id, 'gpt-6.2-sol');
  // 推理档位后缀剥掉；Claude 的点号换横线
  assert.strictEqual(priceOf('gemini-4-neon-xhigh').id, 'gemini-4-neon');
  assert.strictEqual(priceOf('claude-sonnet-5.5-medium').id, 'claude-sonnet-5-5');
  assert.strictEqual(priceOf('claude-opus-4.6-thinking').id, 'claude-opus-4-6');
  // 日期尾巴（ISO 和 8 位）
  assert.strictEqual(priceOf('gpt-5.4-mini-2026-03-17').id, 'gpt-5.4-mini');
  assert.strictEqual(priceOf('claude-opus-4-20250514').id, 'claude-opus-4-20250514');
  // 前缀：短名对到带日期的那一条；横线不够的不前缀匹配
  assert.strictEqual(priceOf('claude-haiku-4-5').id, 'claude-haiku-4-5-20251001');
  // 供应商前缀
  assert.strictEqual(priceOf('anthropic/claude-sonnet-4.6').id, 'claude-sonnet-4-6');
  assert.strictEqual(priceOf('claude-deepseek-v4-pro').id, 'deepseek-v4-pro');
  // agy 的显示名、tiered、调度员别名
  assert.strictEqual(priceOf('Gemini 3.8 Flash (High)').id, 'gemini-3.8-flash');
  assert.strictEqual(priceOf('gemini-3.8-flash-tiered').id, 'gemini-3.8-flash');
  assert.strictEqual(priceOf('gemini-flash-worker-agy').id, 'gemini-4-hydrogen');
  // flash-tiered 只精确回退，不能前缀匹配到 flash-lite
  assert.ok(candidates('gemini-3.5-flash-tiered').find((c) => c.id === 'gemini-3.5-flash').prefix === false);
  assert.deepStrictEqual(candidates('unknown'), []);
});

test('本项目补的认法：短名别名、调度模式、CC Switch 没有的模型', () => {
  assert.strictEqual(priceOf('k3-256k').id, 'kimi-k3'); // Kimi Code 的短名
  assert.strictEqual(priceOf('k3.1-pro-256k').id, 'kimi-k3.1-pro');
  assert.strictEqual(priceOf('orchestrator-carbon').id, 'gemini-4-carbon');
  assert.strictEqual(priceOf('kimi-for-coding').from, 'own');
  assert.strictEqual(priceOf('gpt-6-cyber').from, 'own');
  assert.strictEqual(priceOf('cursor-auto'), null);
  assert.strictEqual(priceOf('codex-auto-review'), null);
});

test('免费模型按 0 元算，算认出了', () => {
  for (const n of ['hy4-free', 'deepseek-v4-flash-free', 'openrouter/some-model:free']) {
    const p = priceOf(n);
    assert.strictEqual(p.from, 'free', n);
    assert.deepStrictEqual(pick(p), { i: 0, o: 0, cr: 0, cw: 0 });
  }
  const c = costOf([
    { name: 'hy4-free', in: 1e6, out: 1e6, cr: 0, cw: 0 },
    { name: 'codex-auto-review', in: 10, out: 0, cr: 0, cw: 0 },
  ]);
  assert.strictEqual(c.usd, 0);
  assert.strictEqual(c.priced, 2e6);
  assert.strictEqual(c.free, 1);
  assert.strictEqual(c.unknown, 1);
  assert.deepStrictEqual(c.unknownNames, ['codex-auto-review']);
});

test('算法：和 CC Switch calculator.rs 的测试用例一致', () => {
  const p = { i: 3, o: 15, cr: 0.3, cw: 3.75 };
  // Claude 口径：input 已是新鲜输入
  near(usdOf({ in: 1000, out: 500, cr: 200, cw: 100 }, p), 0.010935);
  // 1 小时档缓存写按 1.6 倍：Opus 4.8，400 个 5 分钟档 + 600 个 1 小时档 = 0.0085
  near(usdOf({ in: 0, out: 0, cr: 0, cw: 1000, cw1h: 600 }, { i: 5, o: 25, cr: 0.5, cw: 6.25 }), 0.0085);
  // cw1h 不会比 cw 多
  near(usdOf({ cw: 100, cw1h: 999 }, p), (100 * 1.6 * 3.75) / 1e6);
  const c = costOf([{ name: 'claude-opus-4-8', in: 1e6, out: 1e6, cr: 1e6, cw: 1e6 }]);
  near(c.usd, 5 + 25 + 0.5 + 6.25);
  assert.strictEqual(c.cny, c.usd * USD_CNY);
});

test('算法：Codex 的输入含缓存，读取器先扣缓存读写，计价不再扣第二遍', async () => {
  // CC Switch 的 Codex 用例：input 1000（含缓存读 200、缓存写 100），输出 500 → 0.010035
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-price-'));
  const f = path.join(dir, 'rollout-2026-05-25T00-00-00-dddddddd-0000-7000-8000-000000000009.jsonl');
  const lines = [
    { timestamp: '2026-05-25T07:50:00.000Z', type: 'session_meta', payload: { id: 'dddddddd-0000-7000-8000-000000000009', cwd: 'D:\\p', timestamp: '2026-05-25T07:50:00.000Z' } },
    { timestamp: '2026-05-25T07:50:01.000Z', type: 'turn_context', payload: { model: 'gpt-x-test' } },
    { timestamp: '2026-05-25T07:50:02.000Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 200, cache_write_input_tokens: 100, output_tokens: 500, total_tokens: 1500 } } } },
  ];
  fs.writeFileSync(f, lines.map((o) => JSON.stringify(o)).join('\n') + '\n');
  const evs = [];
  const ctx = { state: {}, emit: (e) => evs.push(e), bad() {}, bytes() {}, year: 2026 };
  await codex.parse({ path: f, size: fs.statSync(f).size, mtime: 0, btime: 0 }, ctx);
  fs.rmSync(dir, { recursive: true, force: true });
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].cw, a[0].out], [700, 200, 100, 500]);
  near(usdOf(a[0], { i: 3, o: 15, cr: 0.3, cw: 3.75 }), 0.010035);
});

test('用户本机 CC Switch 价格：只取价格字段覆盖，坏文件安静回退', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-ccs-'));
  const f = path.join(dir, 'model-pricing.json');
  const put = (o) => fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o));
  try {
    put({
      version: 1,
      modelsDevSync: { autoSyncEnabled: true },
      models: [
        { modelId: 'gpt-6.2-sol', displayName: 'x', inputCostPerMillion: '1', outputCostPerMillion: '2', cacheReadCostPerMillion: '0.1', cacheCreationCostPerMillion: '0' },
        { modelId: 'my-local-model', displayName: 'y', inputCostPerMillion: '0.5', outputCostPerMillion: '1', cacheReadCostPerMillion: '0', cacheCreationCostPerMillion: '0' },
        { modelId: 'broken', displayName: 'z', inputCostPerMillion: '-1', outputCostPerMillion: 'abc', cacheReadCostPerMillion: '0', cacheCreationCostPerMillion: '0' },
      ],
      deletedModelIds: ['minimax-m3'],
    });
    const u = loadUserPrices({ file: f });
    assert.deepStrictEqual(u.models.map((m) => m.id), ['gpt-6.2-sol', 'my-local-model']);
    assert.deepStrictEqual(Object.keys(u.models[0]).sort(), ['cr', 'cw', 'i', 'id', 'o']);
    assert.deepStrictEqual(pick(priceOf('gpt-6.2-sol', u)), { i: 1, o: 2, cr: 0.1, cw: 0 });
    assert.strictEqual(priceOf('gpt-6.2-sol', u).from, 'user');
    assert.strictEqual(priceOf('my-local-model', u).i, 0.5);
    assert.strictEqual(priceOf('minimax-m3', u), null); // 用户在 CC Switch 里删掉的
    assert.strictEqual(priceOf('gpt-6.2-sol').i, 2); // 不传覆盖时还是内置价
    assert.strictEqual(costOf([{ name: 'gpt-6.2-sol', in: 1e6 }], 0, u).userPrices, true);
    assert.strictEqual(costOf([{ name: 'gpt-6.2-sol', in: 1e6 }]).userPrices, false);
    put('{ 这不是 JSON');
    assert.strictEqual(loadUserPrices({ file: f }), null);
    put({ version: 99, models: [{ modelId: 'a', inputCostPerMillion: '1', outputCostPerMillion: '1', cacheReadCostPerMillion: '1', cacheCreationCostPerMillion: '1' }] });
    assert.strictEqual(loadUserPrices({ file: f }), null);
    put([1, 2]);
    assert.strictEqual(loadUserPrices({ file: f }), null);
    assert.strictEqual(loadUserPrices({ file: path.join(dir, 'nope.json') }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

