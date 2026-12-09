import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src, { jsonArraySplitter, mainPath, sniffExport } from '../src/sources/chatgpt.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = path.join(here, 'fixtures', 'chatgpt');
const ZIP = path.join(fx, 'chatgpt-export-2026-03.zip');
const ZIP64 = path.join(fx, 'chatgpt-export-split-zip64.zip');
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

test('切 JSON 数组：字符串里的括号和转义、任意位置断块', () => {
  const arr = [{ a: '}]{[', b: 'say "hi" \\ ok' }, { n: [1, [2, { x: '\\"' }]] }, { c: '中文😀' }];
  const buf = Buffer.from('﻿  ' + JSON.stringify(arr, null, 2) + '\n');
  for (const step of [1, 2, 3, 7, 64, buf.length]) {
    const got = [];
    let bad = 0;
    const sp = jsonArraySplitter((v) => got.push(v), () => bad++);
    for (let i = 0; i < buf.length; i += step) sp.push(buf.subarray(i, i + step));
    sp.end();
    assert.deepStrictEqual(got, arr, '步长 ' + step);
    assert.strictEqual(bad, 0);
  }
  // 顶层是对象：整个交出；截断：记一次坏
  const got = [];
  let bad = 0;
  const sp = jsonArraySplitter((v) => got.push(v), () => bad++);
  sp.push(Buffer.from('{"conversations":[{"id":1}]}'));
  sp.end();
  assert.deepStrictEqual(got, [{ conversations: [{ id: 1 }] }]);
  const sp2 = jsonArraySplitter((v) => got.push(v), () => bad++);
  sp2.push(Buffer.from('[{"id":1},{"id":'));
  sp2.end();
  assert.strictEqual(bad, 1);
  assert.strictEqual(got.length, 2);
});

test('嗅探：分清 ChatGPT 和 Claude 网页版', () => {
  assert.strictEqual(sniffExport('[{"title":"x","create_time":1,"mapping":{"a":{}}}]'), 'chatgpt');
  assert.strictEqual(sniffExport('[{"uuid":"x","name":"y","chat_messages":[{"sender":"human"}]}]'), 'claudeweb');
  // 正文里出现另一家的字段名（被转义）不算
  assert.strictEqual(sniffExport('[{"uuid":"x","name":"讲讲 \\"mapping\\": {} 是啥","chat_messages":[]}]'), 'claudeweb');
  assert.strictEqual(sniffExport('[]'), '');
  assert.strictEqual(sniffExport('hello'), '');
  assert.strictEqual(sniffExport(''), '');
});

test('当前分支：沿 current_node 往上走；没有就取最晚叶子；有环不死循环', () => {
  const m = { r: { parent: null, children: ['a', 'b'] }, a: { parent: 'r', children: [], message: { create_time: 5 } }, b: { parent: 'r', children: [], message: { create_time: 9 } } };
  assert.strictEqual(mainPath(m, 'a').length, 2);
  assert.strictEqual(mainPath(m, null)[1], m.b);
  const loop = { x: { parent: 'y', children: [] }, y: { parent: 'x', children: ['x'] } };
  assert.strictEqual(mainPath(loop, 'x').length, 2);
});

test('chatgpt：找文件只认自己的导出', () => {
  const files = src.find(ioWith([fx, path.join(here, 'fixtures', 'claudeweb')]));
  assert.deepStrictEqual(files.map((f) => path.basename(f.path)).sort(), ['chatgpt-export-2026-03.zip', 'chatgpt-export-split-zip64.zip', 'conversations.json']);
  assert.ok(files.every((f) => f.group === 'chatgpt-export'));
  const z = files.find((f) => f.path === ZIP);
  assert.deepStrictEqual(z.entries.map((e) => e.name), ['conversations.json']); // 不碰 user.json
  assert.deepStrictEqual(files.find((f) => f.path === ZIP64).entries.map((e) => e.name), ['export/conversations-000.json', 'export/conversations-001.json']);
  assert.deepStrictEqual(src.find(ioWith([])), []);
  assert.deepStrictEqual(src.find(ioWith([path.join(fx, '不存在.zip')])), []);
});

test('chatgpt：下载目录里名字像导出包的 zip 也认', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-gpt-'));
  try {
    fs.mkdirSync(path.join(home, 'Downloads'));
    const name = 'a'.repeat(64) + '-2026-03-10-12-00-00.zip';
    fs.copyFileSync(ZIP, path.join(home, 'Downloads', name));
    fs.copyFileSync(ZIP, path.join(home, 'Downloads', '随便什么.zip')); // 名字不像，不看
    fs.copyFileSync(path.join(here, 'fixtures', 'claudeweb', 'data-2026-03-10-12-00-00-batch-0000.zip'), path.join(home, 'Downloads', 'chatgpt-but-claude.zip')); // 名字像，内容不是
    assert.deepStrictEqual(src.find(ioWith([], home)).map((f) => path.basename(f.path)), [name]);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('chatgpt：主样例的事件', async () => {
  const { evs, bad } = await runAll(src.find(ioWith([ZIP])));
  // 人话：c-1 两句（隐藏的自定义指令、被编辑掉的旧提问不算）、c-2 两句（一句只有图）、c-4 两句
  assert.strictEqual(by(evs, 'u').length, 6);
  assert.deepStrictEqual(by(evs, 'u', 'c-1').map((e) => e.text), ['帮我规划东京三日游', '改成大阪']);
  assert.deepStrictEqual(by(evs, 'u', 'c-2').map((e) => e.text), ['', '什么品种？']);
  // 回复：每轮一次
  const fresh = evs.filter((e) => e.k === 'a' && !e.more);
  assert.strictEqual(fresh.length, 6);
  // c-1 第二轮：调联网工具 + 正文，正文只补字数；重新生成的另一版不算
  assert.deepStrictEqual(evs.filter((e) => e.sid === 'c-1' && e.k === 'a' && e.more).map((e) => e.chars), ['大阪三日：道顿堀……'.length]);
  // 思考不计字数
  assert.strictEqual(fresh.find((e) => e.sid === 'c-2').chars, 0);
  // 动手
  assert.deepStrictEqual(by(evs, 't').map((e) => [e.name, e.act]), [['web.run', 'web'], ['python', 'run'], ['dalle.text2im', 'image']]);
  // 模型和时间（秒 → 毫秒，保留小数部分）
  assert.deepStrictEqual([...new Set(fresh.map((e) => e.model))].sort(), ['gpt-4o', 'o3']);
  assert.strictEqual(by(evs, 'u', 'c-1')[0].t, Date.UTC(2026, 2, 10, 2, 1, 0) + 123);
  // 缺 create_time 的助手消息用上一条的时间
  assert.strictEqual(evs.find((e) => e.sid === 'c-2' && e.k === 'a' && e.more).t, Date.UTC(2026, 2, 10, 3, 2, 0));
  // 没有令牌
  assert.ok(evs.every((e) => !e.in && !e.out));
  // 标题
  assert.deepStrictEqual(by(evs, 's').map((e) => e.title), ['旅行计划', '看图', '画个图表']);
  // 坏会话 c-3
  assert.strictEqual(bad, 1);
  assert.ok(!evs.some((e) => e.sid === 'c-3'));
});

test('chatgpt：多份导出重叠只算一次；解压后的文件结果相同', async () => {
  const one = await runAll(src.find(ioWith([ZIP])));
  const plain = await runAll(src.find(ioWith([PLAIN])));
  assert.deepStrictEqual(plain.evs, one.evs);
  const all = await runAll(src.find(ioWith([fx])));
  // 新导出多了 c-1 的一轮和 c-5 一个会话
  assert.strictEqual(by(all.evs, 'u').length, 6 + 1 + 1);
  assert.strictEqual(all.evs.filter((e) => e.k === 'a' && !e.more).length, 6 + 1 + 1);
  assert.deepStrictEqual(by(all.evs, 'u', 'c-1').map((e) => e.text), ['帮我规划东京三日游', '改成大阪', '预算多少']);
  assert.strictEqual(all.evs.find((e) => e.sid === 'c-5' && e.k === 'a').model, 'gpt-5');
});

test('chatgpt：坏文件不抛错', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-gpt-bad-'));
  try {
    const p = path.join(tmp, 'conversations.json');
    fs.writeFileSync(p, '[{"id":"x","mapping":{"r":{"id":"r","message":null,"parent":null,"children":[]}}}, {"id":');
    let bad = 0;
    const ctx = { state: {}, emit() {}, bad: () => bad++, bytes() {}, year: 2026 };
    await src.parse({ path: p, size: 10 }, ctx);
    assert.strictEqual(bad, 1);
    await src.parse({ path: path.join(tmp, '没有.json'), size: 0 }, ctx);
    await src.parse({ path: path.join(tmp, '没有.zip'), size: 0, entries: [{ name: 'conversations.json', method: 8, flags: 0, csize: 10, usize: 10, lho: 0 }] }, ctx);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
