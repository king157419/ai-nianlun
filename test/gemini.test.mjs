import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/gemini.js';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'gemini', 'home');
const io = { home: HOME, plat: process.platform, env: {}, appData: HOME, localData: HOME, share: HOME, extra: [] };

async function runAll(files) {
  const evs = [];
  const ctx = { state: {}, emit: (e) => evs.push(e), bad() {}, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return evs;
}
const files = () => src.find(io).sort((a, b) => (a.path < b.path ? -1 : 1));

test('find：两种格式都找到，同一组', () => {
  const fs = files();
  assert.strictEqual(fs.length, 4);
  assert.ok(fs.some((f) => f.path.endsWith('.json')));
  assert.ok(fs.every((f) => f.group === 'gemini'));
});

test('旧版整份 JSON：人话、回复令牌、工具', async () => {
  const evs = await runAll(files().filter((f) => f.path.endsWith('.json')));
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(
    u.map((e) => e.text),
    ['你好', '看看 @a.py']
  ); // /model 斜杠命令不算；@文件展开的内容不算
  assert.ok(u.every((e) => e.cwd === 'D:\\work\\proj1'));
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].out, a[0].chars, a[0].model], [605, 400, 70, 3, 'gemini-3-flash-preview']);
  const t = evs.filter((e) => e.k === 't');
  assert.deepStrictEqual(
    t.map((e) => e.act),
    ['read', 'run', 'edit']
  );
  assert.strictEqual(t[1].cmd, 'python a.py');
  assert.deepStrictEqual([t[2].file, t[2].add, t[2].del, t[2].edit], ['D:\\work\\proj1\\a.py', 1, 2, 1]);
});

test('新版 jsonl：跳过环境说明和 $set，重写的消息取最后一次，重复文件去重，按哈希反查目录', async () => {
  const evs = await runAll(files().filter((f) => f.path.endsWith('.jsonl')));
  const u = evs.filter((e) => e.k === 'u');
  assert.strictEqual(u.length, 1);
  assert.strictEqual(u[0].text, '帮我写个脚本');
  assert.strictEqual(u[0].sid, '22222222-bbbb-4bbb-8bbb-000000000002');
  assert.strictEqual(u[0].cwd.toLowerCase(), 'd:\\work\\proj2');
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].out, a[0].model], [150, 50, 25, 'gemini-3.1-pro-preview']);
  const t = evs.filter((e) => e.k === 't');
  assert.strictEqual(t.length, 1);
  assert.deepStrictEqual([t[0].act, t[0].add], ['write', 2]);
  // 只有环境说明的那个会话什么都不交
  assert.ok(!evs.some((e) => e.sid.startsWith('33333333')));
});
