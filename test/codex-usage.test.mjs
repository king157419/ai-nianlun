// Codex 令牌记账：恢复 / 分叉出来的文件不能把继承来的历史累计值再算一遍（0.1.4 修的头号问题），
// 以及照 CC Switch（session_usage_codex.rs，提交 39f1059d）补上的几种情形。样例都在临时目录里现造。
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import src from '../src/sources/codex.js';

const P = '11111111-0000-7000-8000-00000000000';
const usage = (input, cached, output) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output });
const tok = (ts, total, last, extra = {}) => ({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: last }, rate_limits: { limit_id: 'codex' }, ...extra } });
const meta = (ts, payload, ordinal = 0) => ({ timestamp: ts, ordinal, type: 'session_meta', payload: { cwd: 'D:\\proj', cli_version: '0.122.0', originator: 'codex-tui', ...payload } });
const turn = (ts, model) => ({ timestamp: ts, type: 'turn_context', payload: { model } });

function home(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-codex-'));
  for (const [rel, lines] of Object.entries(files)) {
    const p = path.join(root, '.codex', rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }
  return root;
}
function parseAll(root) {
  const io = { home: root, plat: process.platform, env: {}, appData: root, localData: root, share: root, extra: [] };
  const out = {};
  for (const f of src.find(io)) {
    const evs = [];
    src.parse(f, { state: {}, emit: (e) => evs.push(e), bad() {}, bytes() {}, year: 2026 });
    out[path.basename(f.path)] = evs.filter((e) => e.k === 'a' && !e.more);
  }
  return out;
}
const total = (a) => a.reduce((s, e) => ({ in: s.in + e.in, cr: s.cr + e.cr, out: s.out + e.out }), { in: 0, cr: 0, out: 0 });

test('恢复/分叉出来的新编号文件、不带任何标记：第一条累计值很大，只记它的单次用量', () => {
  const root = home({
    ['sessions/2026/06/01/rollout-2026-06-01T10-00-00-' + P + '1.jsonl']: [
      meta('2026-06-01T10:00:00.000Z', { id: P + '1' }),
      turn('2026-06-01T10:00:01.000Z', 'gpt-5.5'),
      // 累计值里带着之前会话的五千万 token，这一次自己只用了 1200 输入（其中 1000 命中缓存）、80 输出
      tok('2026-06-01T10:00:05.000Z', usage(50_000_000, 48_000_000, 300_000), usage(1200, 1000, 80)),
      tok('2026-06-01T10:00:05.100Z', usage(50_000_000, 48_000_000, 300_000), usage(1200, 1000, 80)), // 重复发的
      tok('2026-06-01T10:00:09.000Z', usage(50_001_500, 48_001_300, 300_050), usage(1500, 1300, 50)),
    ],
  });
  const a = Object.values(parseAll(root))[0];
  assert.strictEqual(a.length, 2);
  assert.deepStrictEqual(total(a), { in: 200 + 200, cr: 1000 + 1300, out: 130 });
  fs.rmSync(root, { recursive: true, force: true });
});

test('同一个父会话分叉出好几个子文件（旧版把父会话的令牌记录原样抄进去）：每个只记自己的', () => {
  const parent = P + '2';
  const pLines = [meta('2026-06-02T08:00:00.000Z', { id: parent }), turn('2026-06-02T08:00:01.000Z', 'gpt-5.5')];
  let t = { i: 0, c: 0, o: 0 };
  for (let k = 0; k < 5; k++) {
    const l = usage(10_000, 8000, 300);
    t = { i: t.i + 10_000, c: t.c + 8000, o: t.o + 300 };
    pLines.push(tok(`2026-06-02T08:0${k + 1}:00.000Z`, usage(t.i, t.c, t.o), l));
  }
  const files = { ['sessions/2026/06/02/rollout-2026-06-02T08-00-00-' + parent + '.jsonl']: pLines };
  for (let c = 0; c < 3; c++) {
    const id = P.slice(0, -1) + '3' + c;
    const ts = `2026-06-02T09:0${c}:00.000Z`;
    const copied = pLines.filter((l) => l.type === 'event_msg').map((l) => ({ ...l, timestamp: ts.replace('00.000Z', '00.005Z') })); // 抄来的，时间改成分叉那一刻
    files[`sessions/2026/06/02/rollout-2026-06-02T09-0${c}-00-${id}.jsonl`] = [
      meta(ts, { id, forked_from_id: parent, source: { subagent: { thread_spawn: { parent_thread_id: parent, depth: 1 } } } }),
      turn(ts, 'gpt-5.4-mini'),
      ...copied,
      tok(`2026-06-02T09:0${c}:30.000Z`, usage(t.i + 2000, t.c + 1500, t.o + 100), usage(2000, 1500, 100)),
    ];
  }
  const res = parseAll(home(files));
  const kids = Object.entries(res).filter(([k]) => !k.includes(parent));
  assert.strictEqual(kids.length, 3);
  for (const [, a] of kids) {
    assert.strictEqual(a.length, 1, '抄来的 5 条不算');
    assert.deepStrictEqual(total(a), { in: 500, cr: 1500, out: 100 });
    assert.ok(a.every((e) => e.model === 'gpt-5.4-mini'));
  }
  const p = Object.entries(res).find(([k]) => k.includes(parent))[1];
  assert.deepStrictEqual(total(p), { in: 10_000, cr: 40_000, out: 1500 });
});

test('父会话文件已经不在了：和分叉同一秒冒出来的那串抄来的记录也不算', () => {
  const id = P + '4';
  const ts = '2026-06-03T09:00:00.000Z';
  const res = parseAll(
    home({
      ['sessions/2026/06/03/rollout-2026-06-03T09-00-00-' + id + '.jsonl']: [
        meta(ts, { id, forked_from_id: '99999999-0000-7000-8000-000000000000' }),
        tok('2026-06-03T09:00:00.004Z', usage(10_000, 8000, 300), usage(10_000, 8000, 300)),
        tok('2026-06-03T09:00:00.005Z', usage(20_000, 16_000, 600), usage(10_000, 8000, 300)),
        tok('2026-06-03T09:00:20.000Z', usage(22_000, 17_500, 700), usage(2000, 1500, 100)),
      ],
    })
  );
  assert.deepStrictEqual(total(Object.values(res)[0]), { in: 500, cr: 1500, out: 100 });
});

test('照 CC Switch：换个 limit_id 重发不算两次；远程压缩只写在 token_usage_record 里的那次补记', () => {
  const id = P + '5';
  const res = parseAll(
    home({
      ['sessions/2026/06/04/rollout-2026-06-04T09-00-00-' + id + '.jsonl']: [
        meta('2026-06-04T09:00:00.000Z', { id }),
        turn('2026-06-04T09:00:01.000Z', 'gpt-5.5'),
        tok('2026-06-04T09:00:05.000Z', usage(1000, 0, 100), usage(1000, 0, 100)),
        tok('2026-06-04T09:00:05.500Z', usage(1000, 0, 100), usage(1000, 0, 100), { rate_limits: { limit_id: 'codex_other' } }),
        { timestamp: '2026-06-04T09:01:00.000Z', type: 'token_usage_record', payload: { response_id: 'resp_1', usage: usage(5000, 4000, 20) } },
        tok('2026-06-04T09:01:00.100Z', usage(1000, 0, 100), usage(0, 0, 0)),
      ],
    })
  );
  const a = Object.values(res)[0];
  assert.strictEqual(a.length, 2);
  assert.deepStrictEqual(total(a), { in: 1000 + 1000, cr: 4000, out: 120 });
});

test('旧版子代理文件把 subagent_history_start_ordinal 写在文件末尾之后：整个文件都是自己的，照记', () => {
  const id = P + '6';
  const res = parseAll(
    home({
      ['sessions/2026/06/05/rollout-2026-06-05T09-00-00-' + id + '.jsonl']: [
        meta('2026-06-05T09:00:00.000Z', { id, subagent_history_start_ordinal: 4, source: { subagent: { thread_spawn: { parent_thread_id: P + '7' } } } }, 0),
        { ...turn('2026-06-05T09:00:01.000Z', 'gpt-5.4-mini'), ordinal: 1 },
        { ...tok('2026-06-05T09:00:05.000Z', usage(1000, 500, 10), usage(1000, 500, 10)), ordinal: 2 },
        { ...tok('2026-06-05T09:00:09.000Z', usage(2100, 1400, 30), usage(1100, 900, 20)), ordinal: 3 },
      ],
    })
  );
  const a = Object.values(res)[0];
  assert.strictEqual(a.length, 2);
  assert.ok(a.every((e) => e.sub === true));
  assert.deepStrictEqual(total(a), { in: 700, cr: 1400, out: 30 });
});
