import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/kimi.js';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'kimi', 'home');
const io = { home, plat: process.platform, env: {}, appData: home, localData: home, share: home, extra: [] };
const SID = 'session_11111111-2222-4333-8444-555555555555';

async function runAll() {
  const files = src.find(io).sort((a, b) => (a.path < b.path ? -1 : 1));
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

test('kimi：每个代理一份 wire.jsonl，cwd 来自 state.json', async () => {
  const { files } = await runAll();
  const real = files.filter((f) => f.sid === SID);
  assert.strictEqual(real.length, 2);
  assert.strictEqual(real.filter((f) => f.sub).length, 1);
  assert.ok(real.every((f) => f.cwd === 'D:/demo/todo'));
});

test('kimi：只认 origin=user 的提问和追加', async () => {
  const { evs, bad } = await runAll();
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(u.map((e) => e.text), ['做一个待办应用', '用绿色']);
  assert.ok(u.every((e) => e.sid === SID && e.cwd === 'D:/demo/todo'));
  assert.strictEqual(bad, 1);
});

test('kimi：令牌只加 usageScope=turn', async () => {
  const { evs } = await runAll();
  const a = evs.filter((e) => e.k === 'a' && !e.sub);
  assert.strictEqual(a.length, 3);
  assert.ok(a.every((e) => e.model === 'k3-256k'));
  assert.strictEqual(a.reduce((s, e) => s + e.in, 0), 125);
  assert.strictEqual(a.reduce((s, e) => s + e.out, 0), 65);
  assert.strictEqual(a.reduce((s, e) => s + e.cr, 0), 1900);
  assert.strictEqual(a[0].chars, 4);
});

test('kimi：工具调用与改动', async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't' && !e.sub);
  assert.deepStrictEqual(t.map((e) => e.name), ['Write', 'Bash', 'Edit']);
  assert.deepStrictEqual(t.map((e) => e.act), ['write', 'run', 'edit']);
  assert.strictEqual(t[0].add, 2);
  assert.strictEqual(t[1].cmd, 'npm test');
  assert.deepStrictEqual([t[2].add, t[2].del], [3, 1]);
});

test('kimi：子代理标 sub、不发人话；空会话什么也不发；标题', async () => {
  const { evs } = await runAll();
  const sub = evs.filter((e) => e.sub);
  assert.deepStrictEqual(sub.map((e) => e.k).sort(), ['a', 't']);
  assert.ok(sub.every((e) => e.sid === SID));
  assert.ok(!evs.some((e) => e.sid === 'session_empty'));
  const s = evs.filter((e) => e.k === 's');
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].title, '做一个待办应用');
});
