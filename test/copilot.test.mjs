import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/copilot.js';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'copilot', 'home');
const io = { home: HOME, plat: process.platform, env: {}, appData: HOME, localData: HOME, share: HOME, extra: [] };
const S = '5e551011-0000-4000-8000-000000000001';

async function run(file) {
  const evs = [];
  const ctx = { state: {}, emit: (e) => evs.push(e), bad() {}, bytes() {}, year: 2026 };
  await src.parse(file, ctx);
  return evs;
}

test('find：只认有 events.jsonl 的会话目录，空壳跳过', () => {
  const fs = src.find(io);
  assert.strictEqual(fs.length, 1);
  assert.ok(fs[0].path.includes(S));
});

test('事件：人话、用量（减掉缓存）、子代理、重复行', async () => {
  const evs = await run(src.find(io)[0]);
  const u = evs.filter((e) => e.k === 'u');
  assert.strictEqual(u.length, 1); // 子代理收到的任务、system-reminder 都不算
  assert.deepStrictEqual([u[0].text, u[0].sid, u[0].cwd], ['查一下天气', S, 'D:/w/c']);

  const a = evs.filter((e) => e.k === 'a' && !e.more);
  assert.strictEqual(a.length, 3); // 重复的那行用量不再算
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].cw, a[0].out, a[0].model], [10, 0, 990, 50, 'gpt-6-luna']);
  assert.deepStrictEqual([a[1].in, a[1].cr, a[1].cw, a[1].out], [10, 990, 200, 30]);
  assert.strictEqual(a[2].sub, true);
  assert.strictEqual(a.filter((e) => !e.sub).length, 2);
  const tot = (k) => evs.filter((e) => e.k === 'a').reduce((s, e) => s + (e[k] || 0), 0);
  assert.deepStrictEqual([tot('in'), tot('cr'), tot('cw'), tot('out')], [120, 990, 1190, 85]);
  const more = evs.filter((e) => e.k === 'a' && e.more);
  assert.deepStrictEqual(
    more.map((e) => e.chars),
    [3, 3]
  );

  const t = evs.filter((e) => e.k === 't');
  assert.deepStrictEqual(
    t.map((e) => [e.name, e.act]),
    [
      ['powershell', 'run'],
      ['str_replace', 'edit'],
      ['create', 'write'],
      ['view', 'read'],
    ]
  );
  assert.strictEqual(t[0].cmd, 'Get-Date');
  assert.deepStrictEqual([t[1].file, t[1].add, t[1].del, t[1].edit], ['D:/w/c/a.md', 2, 1, 1]);
  assert.strictEqual(t[2].add, 3);
  assert.strictEqual(t[3].sub, true);
});
