import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/deepseek.js';
import { unzstdAll } from '../src/node/zstd.js';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'deepseek', 'home');
const io = { home, plat: process.platform, env: {}, appData: home, localData: home, share: home, extra: [] };

async function runAll() {
  const files = src.find(io).sort((a, b) => (a.path < b.path ? -1 : 1));
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

test('多帧 zstd 能全部解开', () => {
  const buf = Buffer.concat([zlib.zstdCompressSync(Buffer.from('a\n')), zlib.zstdCompressSync(Buffer.from('b\n')), zlib.zstdCompressSync(Buffer.from('c\n'))]);
  assert.strictEqual(zlib.zstdDecompressSync(buf).toString(), 'a\n'); // Node 自带的只解第一帧
  assert.strictEqual(unzstdAll(buf).toString(), 'a\nb\nc\n');
  // 最后一帧没写完：前面的照常返回
  assert.strictEqual(unzstdAll(buf.subarray(0, buf.length - 3)).toString(), 'a\nb\n');
});

test('deepseek：找到三个会话文件', async () => {
  const { files } = await runAll();
  assert.strictEqual(files.length, 3);
});

test('deepseek：只认真人消息、按 id 去重', async () => {
  const { evs, bad } = await runAll();
  const u = evs.filter((e) => e.k === 'u');
  assert.strictEqual(u.length, 1);
  assert.strictEqual(u[0].text, '帮我写一个计算器');
  assert.strictEqual(u[0].cwd, 'D:\\demo\\calc');
  assert.strictEqual(u[0].sid, 'session-11111111-aaaa-4aaa-8aaa-000000000001');
  assert.strictEqual(bad, 1);
});

test('deepseek：每步一次回复，令牌逐步相加', async () => {
  const { evs } = await runAll();
  const a = evs.filter((e) => e.k === 'a' && !e.sub);
  assert.strictEqual(a.length, 3);
  assert.deepStrictEqual(a.map((e) => e.model), ['deepseek-flash', 'deepseek-flash', 'deepseek-flash']);
  assert.strictEqual(a.reduce((s, e) => s + e.in, 0), 1210);
  assert.strictEqual(a.reduce((s, e) => s + e.out, 0), 135);
  assert.strictEqual(a.reduce((s, e) => s + e.cr, 0), 2000);
  assert.strictEqual(a[2].chars, 4);
});

test('deepseek：工具调用只数 tool/call', async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't' && !e.sub);
  assert.deepStrictEqual(t.map((e) => e.name), ['write', 'pwsh', 'edit']);
  assert.deepStrictEqual(t.map((e) => e.act), ['write', 'run', 'edit']);
  assert.strictEqual(t[0].add, 3);
  assert.strictEqual(t[1].cmd, 'python calc.py');
  assert.strictEqual(t[2].add, 2);
  assert.strictEqual(t[2].del, 1);
});

test('deepseek：子代理标 sub，不发人话；空会话什么也不发；标题取最后一条', async () => {
  const { evs } = await runAll();
  const sub = evs.filter((e) => e.sub);
  assert.strictEqual(sub.length, 2);
  assert.ok(!evs.some((e) => e.sid && e.sid.includes('22222222')));
  const s = evs.filter((e) => e.k === 's');
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].title, '计算器小程序');
});
