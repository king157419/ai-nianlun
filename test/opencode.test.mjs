import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/opencode.js';
import { hasSqlite } from '../src/node/sqlite.js';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'opencode', 'home');
const io = { home, plat: process.platform, env: {}, appData: home, localData: home, share: path.join(home, '.local', 'share'), extra: [] };

async function runAll() {
  const files = src.find(io);
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

const skip = !hasSqlite && '这个 Node 没有 node:sqlite';

test('opencode：找到库文件', { skip }, async () => {
  const { files } = await runAll();
  assert.strictEqual(files.length, 1);
});

test('opencode：人话来自用户消息的文本分片，去掉注入的分片；子代理不发', { skip }, async () => {
  const { evs, bad } = await runAll();
  assert.strictEqual(bad, 0);
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(u.map((e) => [e.sid, e.text]), [
    ['ses_A', '做个贪吃蛇'],
    ['ses_A', '做个贪吃蛇'],
    ['ses_B', '整理笔记'],
    ['ses_C', ''],
  ]);
  assert.strictEqual(u[0].cwd, 'D:/demo/game');
});

test('opencode：逐条回复，排除失败和没完成的；事件表能读；没有消息时退回会话累计', { skip }, async () => {
  const { evs } = await runAll();
  const a = evs.filter((e) => e.k === 'a' && !e.sub);
  assert.strictEqual(a.length, 3);
  const [A, B, C] = a;
  assert.deepStrictEqual([A.sid, A.model, A.in, A.out, A.cr, A.chars], ['ses_A', 'deepseek-v4.1-flash-free', 1000, 350, 200, 3]);
  assert.deepStrictEqual([B.sid, B.model, B.in, B.out, B.cr, B.chars], ['ses_B', 'nemotron-3-ultra-free', 700, 70, 100, 4]);
  assert.deepStrictEqual([C.sid, C.model, C.in, C.out], ['ses_C', 'old-model', 5000, 100]);
  // 会话 A 的累计值（999）不能再加一遍
  assert.ok(!a.some((e) => e.in === 999));
});

test('opencode：工具调用；子代理归到主会话并标 sub', { skip }, async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't' && !e.sub);
  assert.deepStrictEqual(t.map((e) => e.name), ['write', 'bash', 'question']);
  assert.strictEqual(t[0].add, 3);
  assert.strictEqual(t[0].act, 'write');
  assert.strictEqual(t[1].cmd, 'node snake.js');
  const sub = evs.filter((e) => e.sub);
  assert.deepStrictEqual(sub.map((e) => e.k).sort(), ['a', 't']);
  assert.ok(sub.every((e) => e.sid === 'ses_A'));
});

test('opencode：默认标题不用', { skip }, async () => {
  const { evs } = await runAll();
  const s = evs.filter((e) => e.k === 's').map((e) => [e.sid, e.title]);
  assert.deepStrictEqual(s.sort(), [
    ['ses_A', '小游戏'],
    ['ses_B', '笔记整理'],
  ]);
});
