// 走第三方转接地址（自定义 model_provider / base_url）的用量：只要日志里有令牌就计数，费用按模型名对官方标价估算；
// 认不出价钱的模型单列「未识别」，不悄悄丢掉。样例照树莓派上 Codex 0.171 走转接地址的会话结构编造（只留结构，没有内容和密钥）。
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import codex from '../src/sources/codex.js';
import { addEvent, newShard } from '../src/core/shard.js';
import { makeClock } from '../src/core/time.js';
import { buildStats } from '../src/core/stats.js';
import { costFacts } from '../src/core/cards.js';
import { setLang } from '../src/core/i18n.js';

function session(model, provider = 'shikong') {
  const id = '01a239bb-a735-76b1-9615-70fe26808' + String(Math.floor(Math.random() * 900) + 100);
  const t = (s) => `2026-12-03T02:28:${String(s).padStart(2, '0')}.000Z`;
  const usage = (i, c, o) => ({ input_tokens: i, cached_input_tokens: c, cache_write_input_tokens: 0, output_tokens: o, reasoning_output_tokens: 0, total_tokens: i + o });
  const lines = [
    { timestamp: t(0), type: 'session_meta', payload: { session_id: id, id, timestamp: t(0), cwd: '/home/user/proj', originator: 'codex_tui', cli_version: '0.171.0', source: 'cli', thread_source: 'user', model_provider: provider, context_window: 258400 } },
    { timestamp: t(1), type: 'turn_context', payload: { turn_id: 't1', cwd: '/home/user/proj', model, effort: 'xhigh' } },
    { timestamp: t(2), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage(21898, 10368, 62), last_token_usage: usage(21898, 10368, 62), model_context_window: 258400 }, rate_limits: { limit_id: 'codex' } } },
    { timestamp: t(3), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage(45000, 30000, 500), last_token_usage: usage(23102, 19632, 438), model_context_window: 258400 } } },
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-relay-'));
  const file = path.join(dir, `rollout-2026-12-03T10-28-49-${id}.jsonl`);
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return { path: file, size: fs.statSync(file).size, dir };
}

async function statsOf(model) {
  const f = session(model);
  const evs = [];
  await codex.parse(f, { state: {}, emit: (e) => evs.push(e), bad() {}, bytes() {}, year: 2026 });
  fs.rmSync(f.dir, { recursive: true, force: true });
  const sh = newShard('codex');
  const clock = makeClock('Asia/Shanghai');
  for (const e of evs) addEvent(sh, e, clock, 2026);
  return { evs, S: buildStats(sh, { year: 2026, name: 'x' }) };
}

test('转接地址：自定义服务方的 Codex 会话照样记令牌，模型名对得上官方标价就估出钱', async () => {
  const { evs, S } = await statsOf('gpt-6.2-astra');
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 2);
  assert.strictEqual(a[0].model, 'gpt-6.2-astra');
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].out], [21898 - 10368, 10368, 62]);
  assert.strictEqual(a.reduce((x, e) => x + e.in + e.cr + e.out, 0), 45500);
  assert.ok(S.cost.priced > 0 && S.cost.cny > 0, JSON.stringify(S.cost));
  assert.strictEqual(S.cost.unknownTokens, 0);
});

test('转接地址：认不出价钱的模型不丢，单列「未识别」写出多少 token、叫什么', async () => {
  setLang('zh');
  const { S } = await statsOf('relay-mystery-9');
  assert.strictEqual(S.cost.priced, 0);
  assert.strictEqual(S.cost.unknownTokens, 45500);
  assert.deepStrictEqual(S.cost.unknownNames, ['relay-mystery-9']);
  const rows = costFacts(S.cost);
  assert.strictEqual(rows[0][1], '按模型名对官方标价估算，走转接地址也按官方价');
  assert.strictEqual(rows[1][0], '未识别');
  assert.ok(rows[1][1].includes('4.5 万') && rows[1][1].includes('Relay Mystery 9'), rows[1][1]);
});
