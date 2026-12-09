import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/workbuddy.js';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'workbuddy', 'home');
const io = { home, plat: process.platform, env: {}, appData: home, localData: home, share: home, extra: [] };

async function runAll() {
  const files = src.find(io).sort((a, b) => (a.path < b.path ? -1 : 1));
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

const SID = 'aaaaaaaa-1111-4111-8111-000000000001';

test('workbuddy：主会话和子代理都找到，工具缓存不算', async () => {
  const { files } = await runAll();
  assert.strictEqual(files.length, 2);
  assert.ok(files.every((f) => f.sid === SID));
  assert.strictEqual(files.filter((f) => f.sub).length, 1);
});

test('workbuddy：只认新请求，正文取 user_query', async () => {
  const { evs, bad } = await runAll();
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(u.map((e) => e.text), ['做一个网店首页', '按钮改成绿色']);
  assert.ok(u.every((e) => e.sid === SID && e.cwd === 'd:\\demo\\shop'));
  assert.strictEqual(bad, 1);
});

test('workbuddy：同一个 messageId 合成一次回复，用量拆成新输入和缓存读', async () => {
  const { evs } = await runAll();
  const a = evs.filter((e) => e.k === 'a' && !e.sub).sort((x, y) => x.t - y.t);
  assert.strictEqual(a.length, 3); // 断网占位不算
  assert.deepStrictEqual(a.map((e) => e.model), ['kimi-k3.1-pro', 'kimi-k3.1-pro', 'hy4-free']);
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].out, a[0].chars], [400, 600, 100, 6]);
  assert.deepStrictEqual([a[1].in, a[1].cr, a[1].out, a[1].chars], [100, 1100, 20, 2]);
  assert.deepStrictEqual([a[2].in, a[2].cr, a[2].out], [500, 0, 30]);
});

test('workbuddy：工具调用和改动行数', async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't' && !e.sub);
  assert.deepStrictEqual(t.map((e) => e.name), ['Write', 'Bash', 'Edit']);
  assert.deepStrictEqual(t.map((e) => e.act), ['write', 'run', 'edit']);
  assert.strictEqual(t[0].add, 2);
  assert.strictEqual(t[1].cmd, 'python -m http.server');
  assert.deepStrictEqual([t[2].add, t[2].del], [2, 1]);
});

test('workbuddy：子代理只算令牌和动手，不发人话；标题来自 ai-title', async () => {
  const { evs } = await runAll();
  const sub = evs.filter((e) => e.sub);
  assert.deepStrictEqual(sub.map((e) => e.k).sort(), ['a', 't']);
  assert.ok(sub.every((e) => e.sid === SID));
  const s = evs.filter((e) => e.k === 's');
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].title, '网店首页');
});
