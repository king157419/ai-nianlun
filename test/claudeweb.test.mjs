import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/claudeweb.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = path.join(here, 'fixtures', 'claudeweb');
const ZIP = path.join(fx, 'data-2026-03-10-12-00-00-batch-0000.zip');
const PLAIN = path.join(fx, 'unzipped', 'conversations.json');
const ioWith = (extra, home = path.join(fx, '没有家')) => ({ home, plat: 'linux', env: {}, appData: '', localData: '', extra });

async function runAll(files) {
  const evs = [];
  let bad = 0;
  const groups = new Map();
  for (const f of files) {
    if (!groups.has(f.group)) groups.set(f.group, []);
    groups.get(f.group).push(f);
  }
  for (const g of groups.values()) {
    const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
    for (const f of g) await src.parse(f, ctx);
  }
  return { evs, bad };
}
const by = (evs, k, sid) => evs.filter((e) => e.k === k && (!sid || e.sid === sid));

test('claudeweb：基本信息', () => {
  assert.strictEqual(src.id, 'claudeweb');
  assert.strictEqual(src.name, 'Claude 网页版');
});

test('claudeweb：找文件只认自己的导出，只解 conversations.json', () => {
  const files = src.find(ioWith([fx, path.join(here, 'fixtures', 'chatgpt')]));
  assert.deepStrictEqual(files.map((f) => path.basename(f.path)).sort(), ['conversations.json', 'data-2026-03-10-12-00-00-batch-0000.zip']);
  assert.ok(files.every((f) => f.path.startsWith(fx)));
  assert.deepStrictEqual(files.find((f) => f.path === ZIP).entries.map((e) => e.name), ['conversations.json']); // 不碰 users.json
});

test('claudeweb：下载目录里的 data-*.zip', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-cw-'));
  try {
    fs.mkdirSync(path.join(home, 'Downloads'));
    fs.copyFileSync(ZIP, path.join(home, 'Downloads', 'data-abc-2026-03-10-batch-0000.zip'));
    fs.copyFileSync(path.join(here, 'fixtures', 'chatgpt', 'chatgpt-export-2026-03.zip'), path.join(home, 'Downloads', 'data-其实是chatgpt.zip'));
    assert.deepStrictEqual(src.find(ioWith([], home)).map((f) => path.basename(f.path)), ['data-abc-2026-03-10-batch-0000.zip']);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('claudeweb：事件数量和关键字段', async () => {
  const { evs, bad } = await runAll(src.find(ioWith([ZIP])));
  // 人话：cw-1 两句（一句只有附件）、cw-3 两句（被编辑掉的分支不算）、cw-5 一句
  assert.strictEqual(by(evs, 'u').length, 5);
  assert.deepStrictEqual(by(evs, 'u', 'cw-1').map((e) => e.text), ['帮我写本周周报', '']);
  assert.deepStrictEqual(by(evs, 'u', 'cw-3').map((e) => e.text), ['给猫取个名字', '要英文的']);
  // 回复：每轮一次；cw-5 里重复的消息只算一次，system 不算
  const fresh = evs.filter((e) => e.k === 'a' && !e.more);
  assert.strictEqual(fresh.length, 5);
  assert.strictEqual(by(evs, 'a', 'cw-5').length, 1);
  // 字数只算 text 块（不含思考、工具）；老格式用 text 字段
  const a1 = by(evs, 'a', 'cw-1');
  assert.deepStrictEqual(a1.map((e) => e.chars), ['先查一下格式。'.length + '周报如下……'.length, '根据附件补充了内容。'.length]);
  assert.deepStrictEqual(by(evs, 'a', 'cw-3').map((e) => e.chars), ['叫年糕？'.length, 'Mochi'.length]);
  // 动手
  assert.deepStrictEqual(by(evs, 't').map((e) => [e.name, e.act]), [['web_search', 'web']]);
  // 时间：ISO 带微秒；坏时间回退到会话创建时间
  const T = Date.UTC(2026, 2, 10, 2, 0, 0);
  assert.strictEqual(by(evs, 'u', 'cw-1')[0].t, T + 60000);
  assert.strictEqual(by(evs, 'u', 'cw-5')[0].t, T + 50 * 60000);
  // 没有模型、没有令牌
  assert.ok(fresh.every((e) => e.model === '' && !e.in && !e.out));
  // 空会话不产生任何事件；坏会话记一次
  assert.ok(!evs.some((e) => e.sid === 'cw-2' || e.sid === 'cw-4'));
  assert.strictEqual(bad, 1);
  // 标题
  assert.deepStrictEqual(by(evs, 's').map((e) => e.title), ['写周报', '取名字']);
  // users.json 里的假邮箱绝不出现在事件里
  assert.ok(!JSON.stringify(evs).includes('example.invalid'));
});

test('claudeweb：zip 和解压文件同组去重，结果一致', async () => {
  const z = await runAll(src.find(ioWith([ZIP])));
  const p = await runAll(src.find(ioWith([PLAIN])));
  assert.deepStrictEqual(p.evs, z.evs);
  const both = await runAll(src.find(ioWith([fx])));
  assert.strictEqual(by(both.evs, 'u').length, 5);
});

test('claudeweb：坏文件不抛错', async () => {
  const ctx = { state: {}, emit() {}, bad() {}, bytes() {}, year: 2026 };
  await src.parse({ path: path.join(fx, '没有.json'), size: 0 }, ctx);
});
