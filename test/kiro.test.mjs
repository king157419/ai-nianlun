import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/kiro.js';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'kiro', 'home');
const io = { home, plat: process.platform, env: {}, appData: path.join(home, 'appdata'), localData: home, share: home, extra: [] };

async function runAll() {
  const files = src.find(io).sort((a, b) => (a.path < b.path ? -1 : 1));
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

test('kiro：执行文件、索引文件、坏文件都被列出，索引安静跳过、坏文件记一笔', async () => {
  const { files, bad } = await runAll();
  assert.strictEqual(files.length, 7);
  assert.strictEqual(bad, 1);
});

test('kiro：每次执行只取最后一句人话，按位置去重', async () => {
  const { evs } = await runAll();
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(u.map((e) => e.text), ['看看这个文件', '再解释一下', '算了换个问题', '再解释一下']);
  assert.ok(u.every((e) => e.sid === 'chat-1111'));
});

test('kiro：回复按成功的模型动作计，没有令牌；say 的字数补到回复上', async () => {
  const { evs } = await runAll();
  const a = evs.filter((e) => e.k === 'a' && !e.more);
  assert.strictEqual(a.length, 3);
  assert.ok(a.every((e) => e.in === 0 && e.out === 0 && e.model === ''));
  const chars = evs.filter((e) => e.k === 'a').reduce((s, e) => s + (e.chars || 0), 0);
  assert.strictEqual(chars, 11);
});

test('kiro：命令动作算动手', async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't');
  assert.strictEqual(t.length, 1);
  assert.strictEqual(t[0].name, 'runCommand');
  assert.strictEqual(t[0].act, 'run');
  assert.strictEqual(t[0].cmd, 'type D:\\demo\\a.cpp');
});
