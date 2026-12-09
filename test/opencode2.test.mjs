// OpenCode 2（2.x）：新表 session_v2 / session_message / session_part。样例库照官方源码结构编造，没在真实的第二版数据上验证过。
import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/opencode.js';
import { hasSqlite } from '../src/node/sqlite.js';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'opencode2', 'home');
const io = { home, plat: process.platform, env: {}, appData: home, localData: home, share: path.join(home, '.local', 'share'), extra: [] };
const skip = !hasSqlite && '这个 Node 没有 node:sqlite';

async function runAll() {
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of src.find(io)) await src.parse(f, ctx);
  return { evs, bad };
}

test('opencode 2：新表里的会话读得出来（角色在 type 列、模型在 data.model.id、令牌含缓存）', { skip }, async () => {
  const { evs, bad } = await runAll();
  assert.strictEqual(bad, 0);
  const a = evs.filter((e) => e.k === 'a' && e.sid === 'ses_NEW' && !e.sub);
  assert.strictEqual(a.length, 1, '失败请求不算');
  assert.deepStrictEqual([a[0].model, a[0].in, a[0].out, a[0].cr, a[0].cw, a[0].chars, a[0].cwd], ['claude-sonnet-5-5', 1200, 100, 5000, 300, 2, 'D:/demo/new']);
  const u = evs.filter((e) => e.k === 'u' && e.sid === 'ses_NEW');
  assert.deepStrictEqual(u.map((e) => e.text), ['写个时钟']);
});

test('opencode 2：工具名在 name、时间在外层 time.created；子代理归到主会话', { skip }, async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't' && e.sid === 'ses_NEW');
  assert.deepStrictEqual(t.filter((e) => !e.sub).map((e) => [e.name, e.act]), [['write', 'write'], ['bash', 'run']]);
  assert.strictEqual(t[0].add, 2);
  assert.strictEqual(t[1].cmd, 'node clock.js');
  const sub = evs.filter((e) => e.sub);
  assert.deepStrictEqual(sub.map((e) => e.k).sort(), ['a', 't']);
  assert.ok(sub.every((e) => e.sid === 'ses_NEW'));
});

test('opencode 2：升级时导入新表的旧会话只算一次；只在旧表里的老会话照样算', { skip }, async () => {
  const { evs } = await runAll();
  const old = evs.filter((e) => e.k === 'a' && e.sid === 'ses_OLD');
  assert.strictEqual(old.length, 1);
  assert.strictEqual(old[0].model, 'glm-5');
  assert.strictEqual(evs.filter((e) => e.k === 'u' && e.sid === 'ses_OLD').length, 1);
  const v1 = evs.filter((e) => e.k === 'a' && e.sid === 'ses_V1');
  assert.deepStrictEqual(v1.map((e) => [e.model, e.in]), [['kimi-k3', 100]]);
  const titles = evs.filter((e) => e.k === 's').map((e) => e.title).sort();
  assert.deepStrictEqual(titles, ['只在旧表', '旧会话', '第二版的会话'].sort());
});
