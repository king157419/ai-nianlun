import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src, { sqlTime } from '../src/sources/ollama.js';
import { hasSqlite } from '../src/node/sqlite.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'ollama');
const local = path.join(dir, 'local');
const none = path.join(dir, 'nothing-here');
const ioOf = (plat, localData = local, appData = none) => ({ home: none, plat, env: {}, appData, localData, share: none, extra: [] });

async function runAll() {
  const files = src.find(ioOf('win32'));
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

const skip = !hasSqlite && '这个 Node 没有 node:sqlite';

test('ollama：时间写法——Go 写的带偏移带纳秒、带 T、不带时区的当 UTC', () => {
  assert.strictEqual(sqlTime('2026-05-01 18:00:01.5+08:00'), Date.parse('2026-05-01T10:00:01.500Z'));
  assert.strictEqual(sqlTime('2026-05-01 18:00:00.123456789+08:00'), Date.parse('2026-05-01T10:00:00.123Z'));
  assert.strictEqual(sqlTime('2026-05-02T09:00:00-07:00'), Date.parse('2026-05-02T16:00:00Z'));
  assert.strictEqual(sqlTime('2026-05-01 10:05:00'), Date.parse('2026-05-01T10:05:00Z'));
  assert.strictEqual(sqlTime('2026-05-01T10:05:00Z'), Date.parse('2026-05-01T10:05:00Z'));
  assert.strictEqual(sqlTime('2026-05-01 10:05:00+0530'), Date.parse('2026-05-01T04:35:00Z'));
  assert.ok(Number.isNaN(sqlTime('昨天')));
  assert.ok(Number.isNaN(sqlTime(null)));
});

test('ollama：Windows 找本地应用数据下的库，苹果找 Application Support，Linux 没有桌面版的库', () => {
  assert.strictEqual(src.find(ioOf('win32')).length, 1);
  assert.strictEqual(src.find(ioOf('darwin')).length, 1);
  assert.strictEqual(src.find(ioOf('linux')).length, 0);
  // 漫游应用数据下有也读（官方源码里没有这个位置）
  assert.strictEqual(src.find(ioOf('win32', none, local)).length, 1);
  // 两个位置是同一个目录时只算一次
  assert.strictEqual(src.find(ioOf('win32', local, local)).length, 1);
});

test('ollama：人话、回复、工具调用；空占位和工具结果不算；没有令牌', { skip }, async () => {
  const { evs, bad } = await runAll();
  assert.strictEqual(bad, 0);
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(u.map((e) => [e.sid, e.text, new Date(e.t).toISOString()]), [
    ['chat-1', '帮我写个天气脚本', '2026-05-01T10:00:01.500Z'],
    ['chat-1', '再来一个', '2026-05-01T10:05:00.000Z'],
    ['chat-2', '你好', '2026-05-02T16:00:00.000Z'],
  ]);
  const a = evs.filter((e) => e.k === 'a');
  assert.deepStrictEqual(a.map((e) => [e.sid, e.model, e.chars]), [
    ['chat-1', 'gpt-oss:20b', 7],
    ['chat-1', 'gpt-oss:20b', 3],
    ['chat-2', 'gpt-oss:120b-cloud', 2],
  ]);
  assert.ok(a.every((e) => e.in === 0 && e.out === 0 && e.cr === 0 && e.cw === 0 && e.cwd === ''));
  const t = evs.filter((e) => e.k === 't');
  assert.deepStrictEqual(t.map((e) => [e.name, e.act]), [
    ['web_search', 'web'],
    ['browser.open', 'web'],
  ]);
  assert.strictEqual(t[0].t, Date.parse('2026-05-01T10:00:05.250Z'));
});

test('ollama：标题来自对话表，空标题不发', { skip }, async () => {
  const { evs } = await runAll();
  assert.deepStrictEqual(evs.filter((e) => e.k === 's').map((e) => [e.sid, e.title]), [['chat-1', '天气脚本']]);
});

test('ollama：账号、设置、附件、思考原文、工具参数和结果一个字都不读出来', { skip }, async () => {
  const { evs } = await runAll();
  assert.ok(!JSON.stringify(evs).includes('SENTINEL'));
});

test('ollama：「名字:标签」的模型名显示成人话', async () => {
  const { prettyModel } = await import('../src/core/fmt.js');
  assert.strictEqual(prettyModel('gpt-oss:20b'), 'GPT OSS 20B');
  assert.strictEqual(prettyModel('qwen3:8b'), 'Qwen3 8B');
  assert.strictEqual(prettyModel('gpt-oss:120b-cloud'), 'GPT OSS 120B Cloud');
  assert.strictEqual(prettyModel('llama3.2:latest'), 'Llama3.2');
  // 原来的写法不变
  assert.strictEqual(prettyModel('claude-opus-5-5'), 'Opus 5.5');
  assert.strictEqual(prettyModel('gpt-5.6-sol'), 'GPT-5.6 Sol');
});
