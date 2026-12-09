import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src, { uriToPath } from '../src/sources/cursor.js';
import { withBigDB } from '../src/node/sqlite-big.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'fixtures', 'cursor');
const io = { home: path.join(root, '没有家'), plat: 'linux', env: {}, appData: root, localData: root, extra: [] };

// 像 run.js 那样：同组文件按创建时间交给同一个 ctx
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

test('cursor：找文件（全局库 + 有库的工作区）', () => {
  const files = src.find(io);
  assert.strictEqual(files.filter((f) => f.kind === 'global').length, 1);
  assert.strictEqual(files.filter((f) => f.kind === 'ws').length, 2); // ws3nodb 没有库
  assert.ok(files.every((f) => f.group === files[0].group));
  assert.deepStrictEqual(src.find({ ...io, appData: path.join(root, '不存在') }), []);
});

test('cursor：事件数量和关键字段', async () => {
  const { evs, bad } = await runAll(src.find(io));
  const fresh = evs.filter((e) => e.k === 'a' && !e.more);
  // 人话：A 两句、B 一句、C 一句（内嵌和独立行重复只算一次）、E 一句、老面板两句；子对话 D 的任务说明不算
  assert.strictEqual(by(evs, 'u').length, 7);
  assert.ok(by(evs, 'u').every((e) => !e.sub));
  assert.deepStrictEqual(by(evs, 'u', 'comp-c').map((e) => e.text), ['这个正则什么意思']);
  // 回复：A 两轮、B 一轮、C 一轮、D 一轮（子）、E 一轮、老面板两轮；Agent 的多个助手气泡合成一次
  assert.strictEqual(fresh.length, 8);
  assert.strictEqual(fresh.filter((e) => e.sub).length, 1);
  assert.strictEqual(fresh.find((e) => e.sid === 'comp-d').model, 'gpt-5');
  // 动手：A 跑命令、B 改文件
  const tools = by(evs, 't');
  assert.strictEqual(tools.length, 2);
  assert.deepStrictEqual(tools.find((e) => e.act === 'run').cmd, 'npm test -- login');
  const ed = tools.find((e) => e.act === 'edit');
  assert.strictEqual(ed.file, 'README.md');
  assert.strictEqual(ed.edit, 1);
  // 项目：工作区映射优先，其次 workspaceIdentifier；孤儿对话没有项目
  assert.ok(by(evs, 'u', 'comp-a').every((e) => e.cwd === 'c:/Users/demo/proj-alpha'));
  assert.strictEqual(by(evs, 'u', 'comp-b')[0].cwd, '/home/demo/beta');
  assert.strictEqual(by(evs, 'u', 'comp-c')[0].cwd, '/home/demo/old-proj');
  assert.strictEqual(by(evs, 'u', 'comp-e')[0].cwd, '');
  // 时间：字符串、数字、timingInfo 兜底、对话创建时间兜底
  const T = Date.UTC(2026, 2, 10, 2, 0, 0);
  assert.deepStrictEqual(by(evs, 'u', 'comp-a').map((e) => e.t), [T + 60000, T + 600000]);
  assert.strictEqual(fresh.find((e) => e.sid === 'comp-a').t, T + 120000);
  assert.strictEqual(by(evs, 'u', 'comp-c')[0].t, T + 120 * 60000);
  // 令牌：只有气泡上非 0 才报
  const a2 = fresh.filter((e) => e.sid === 'comp-a')[1];
  assert.strictEqual(a2.in, 1200);
  assert.strictEqual(a2.out, 300);
  assert.strictEqual(fresh.find((e) => e.sid === 'comp-b').out, 0);
  // 模型：default → cursor-auto
  assert.strictEqual(fresh.find((e) => e.sid === 'comp-b').model, 'cursor-auto');
  // 补充：A 里后面的正文气泡只补字数
  const moreA = evs.filter((e) => e.k === 'a' && e.more && e.sid === 'comp-a');
  assert.strictEqual(moreA.length, 1);
  assert.strictEqual(moreA[0].chars, '问题在事件绑定，已改好。'.length);
  // 标题：有名字的对话才有；子对话、孤儿没有
  assert.deepStrictEqual(by(evs, 's').map((e) => e.sid).sort(), ['chat-tab1', 'comp-a', 'comp-c']);
  // 老面板：两轮，时间用 lastSendTime
  assert.strictEqual(by(evs, 'u', 'chat-tab1').length, 2);
  // 顺序：每个对话里 u 在它的 a 前面
  const seq = evs.filter((e) => e.sid === 'comp-c' && (e.k === 'u' || e.k === 'a')).map((e) => e.k);
  assert.deepStrictEqual(seq, ['u', 'a']);
  // 坏记录：一个坏气泡、一个坏 composerData
  assert.strictEqual(bad, 2);
  // 工具子行（composerId 带换行）、未知类型都没进来
  assert.ok(!evs.some((e) => /task-call/.test(e.sid)));
});

test('cursor：文件不存在或不是库也不抛错', async () => {
  const ctx = { state: {}, emit() {}, bad() {}, bytes() {}, year: 2026 };
  await src.parse({ path: path.join(root, '没有.vscdb'), size: 0, kind: 'global', ws: [] }, ctx);
  const junk = path.join(os.tmpdir(), 'nianlun-junk-' + process.pid + '.vscdb');
  fs.writeFileSync(junk, '这不是数据库');
  try {
    await src.parse({ path: junk, size: 10, kind: 'global', ws: [path.join(root, '没有')] }, ctx);
  } finally {
    fs.rmSync(junk, { force: true });
  }
});

test('cursor：大库只读直开，结果一样，原文件不动', () => {
  const db = path.join(root, 'Cursor', 'User', 'globalStorage', 'state.vscdb');
  const before = fs.statSync(db);
  const q = "SELECT count(*) AS n FROM cursorDiskKV WHERE key >= 'bubbleId:' AND key < 'bubbleId;'";
  const copy = withBigDB(db, (d) => [d.big, d.all(q)[0].n]);
  const direct = withBigDB(db, (d) => [d.big, d.all(q)[0].n], 0); // 上限 0：强制走直开
  assert.deepStrictEqual(copy, [false, 17]);
  assert.deepStrictEqual(direct, [true, 17]);
  // 直开是只读的：写入会失败（fn 里抛错 → 返回 undefined）
  assert.strictEqual(withBigDB(db, (d) => d.all("INSERT INTO ItemTable VALUES ('x','y')"), 0), undefined);
  const after = fs.statSync(db);
  assert.strictEqual(after.size, before.size);
  assert.strictEqual(after.mtimeMs, before.mtimeMs);
  assert.ok(!fs.existsSync(db + '-shm') && !fs.existsSync(db + '-wal'));
  assert.strictEqual(withBigDB(path.join(root, '没有.db'), () => 1, 0), undefined);
});

test('cursor：项目 URI 解码', () => {
  assert.strictEqual(uriToPath('file:///c%3A/Users/me/my%20proj'), 'c:/Users/me/my proj');
  assert.strictEqual(uriToPath('file:///home/me/p'), '/home/me/p');
  assert.strictEqual(uriToPath('vscode-remote://ssh-remote%2Bbox/home/me/p'), 'ssh-remote+box:/home/me/p');
  assert.strictEqual(uriToPath('file://server/share/x'), '//server/share/x');
  assert.strictEqual(uriToPath(''), '');
  assert.strictEqual(uriToPath('file:///bad%zz'), '/bad%zz');
});
