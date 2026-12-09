import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src, { modelName } from '../src/sources/antigravity.js';
import { decode, get, str, first } from '../src/node/protobuf.js';

process.removeAllListeners('warning');
const here = path.dirname(fileURLToPath(import.meta.url));
const home = path.join(here, 'fixtures', 'antigravity', 'home');
const io = { home, plat: process.platform, env: {}, appData: path.join(home, 'AppData'), localData: path.join(home, 'Local'), share: '', extra: [] };

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const D = 'dddddddd-0000-4000-8000-000000000004';
const E = 'eeeeeeee-0000-4000-8000-000000000005';
const H = '88888888-0000-4000-8000-000000000008';
const I = '77777777-0000-4000-8000-000000000009';
const J = '66666666-0000-4000-8000-000000000010';

async function runAll() {
  const files = src.find(io);
  const evs = [];
  let bad = 0;
  for (const f of files) {
    const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
    await src.parse(f, ctx);
  }
  return { files, evs, bad };
}
const of = (evs, k, sid) => evs.filter((e) => e.k === k && (!sid || e.sid === sid));

test('protobuf 线格式：varint、长度前缀、定长、嵌套', () => {
  // 字段1 varint 300；字段2 字符串 "hi"；字段3 嵌套 {1: 7}；字段4 定长32；字段2 再来一次
  const buf = Buffer.from([0x08, 0xac, 0x02, 0x12, 0x02, 0x68, 0x69, 0x1a, 0x02, 0x08, 0x07, 0x25, 1, 2, 3, 4, 0x12, 0x00]);
  const m = decode(buf);
  assert.strictEqual(first(m, 1), 300);
  assert.strictEqual(str(first(m, 2)), 'hi');
  assert.strictEqual(m[2].length, 2);
  assert.strictEqual(get(m, 3, 1), 7);
  assert.strictEqual(first(m, 4).length, 4);
  assert.strictEqual(decode(Buffer.from([0x0a, 0x05, 0x01])), null); // 长度越界 → null，不抛错
  assert.strictEqual(decode(Buffer.from([0x0b])), null); // 废弃的 group 线类型
  // 大 varint（10 字节的 -1）不抛错
  const big = decode(Buffer.from([0x10, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]));
  assert.ok(first(big, 2) > 1e19);
});

test('模型名归一', () => {
  assert.strictEqual(modelName('Gemini 4 Neon (XHigh)'), 'gemini-4-neon-xhigh');
  assert.strictEqual(modelName('Claude Opus 5.5 (High)'), 'claude-opus-5.5-high');
  assert.strictEqual(modelName('claude-opus-5-5-high'), 'claude-opus-5.5-high');
  assert.strictEqual(modelName('gemini-4-hydrogen-tiered-high'), 'gemini-4-hydrogen-high');
  assert.strictEqual(modelName('Gemini 4 Hydrogen (High)'), 'gemini-4-hydrogen-high');
  assert.strictEqual(modelName('MODEL_PLACEHOLDER_M427'), '');
});

test('找文件：按会话 ID 合并，摘要去重，0 步和 0001 年的摘要跳过', async () => {
  const { files } = await runAll();
  const ids = files.map((f) => f.id).sort();
  assert.deepStrictEqual(ids, [A, B, C, D, E, H, I, J].sort());
  const a = files.find((f) => f.id === A);
  assert.ok(a.db.endsWith('.db') && a.tr.endsWith('.jsonl'));
  assert.strictEqual(a.title, '改标题');
  assert.ok(files.find((f) => f.id === E).onlySummary);
});

test('图形版会话库：人输入、回复、工具，失败调用和 CHECKPOINT 不算，截断转录被忽略', async () => {
  const { evs } = await runAll();
  const u = of(evs, 'u', A);
  assert.deepStrictEqual(
    u.map((e) => e.text),
    ['帮我改一下标题', '再写个文件']
  );
  assert.strictEqual(u[0].t, Date.parse('2026-03-10T08:00:01Z'));
  assert.strictEqual(u[0].cwd, 'D:/work/demo');
  const a = of(evs, 'a', A).filter((e) => !e.sub);
  assert.strictEqual(a.length, 2);
  assert.deepStrictEqual(
    a.map((e) => [e.model, e.in, e.out, e.cr, e.cw]),
    [
      ['gemini-4-neon-xhigh', 1000, 200, 5000, 0],
      ['claude-opus-5.5-high', 300, 50, 0, 0],
    ]
  );
  assert.strictEqual(a[0].chars, '好的，已经改了。'.length);
  const t = of(evs, 't', A).filter((e) => !e.sub);
  assert.deepStrictEqual(
    t.map((e) => e.name),
    ['edit_file', 'run_command', 'write_file']
  );
  const [ed, run, wr] = t;
  assert.deepStrictEqual([ed.act, ed.file, ed.add, ed.del, ed.edit], ['edit', 'D:/work/demo/a.md', 2, 1, 1]);
  assert.deepStrictEqual([run.act, run.cmd], ['run', 'npm test']);
  assert.deepStrictEqual([wr.act, wr.file, wr.add], ['write', 'D:/work/demo/b.py', 3]);
  const s = of(evs, 's', A);
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].title, '改标题');
});

test('子代理会话：标 sub，挂在父会话名下，里面的人输入不发', async () => {
  const { evs } = await runAll();
  const sub = evs.filter((e) => e.sub && e.sid === A);
  assert.ok(sub.length >= 2);
  assert.ok(!sub.some((e) => e.k === 'u'));
  const a = sub.find((e) => e.k === 'a');
  assert.deepStrictEqual([a.model, a.in, a.out, a.cr], ['gemini-4-carbon-high', 400, 40, 4000]);
  assert.strictEqual(sub.find((e) => e.k === 't').act, 'web');
  assert.ok(!evs.some((e) => e.sid === B));
});

test('只有转录：去掉包装，系统注入和 CHECKPOINT 不算，坏行记一笔', async () => {
  const { evs, bad } = await runAll();
  assert.deepStrictEqual(
    of(evs, 'u', C).map((e) => e.text),
    ['画一张图']
  );
  const a = of(evs, 'a', C);
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].model, a[0].in, a[0].out, a[0].cr, a[0].chars], ['gemini-4-hydrogen-high', 700, 70, 100, 3]);
  assert.strictEqual(of(evs, 't', C)[0].act, 'image');
  assert.strictEqual(bad, 1);
});

test('旧版 .pb 和只剩摘要的会话：各一个空 u 加一个 a', async () => {
  const { evs } = await runAll();
  const du = of(evs, 'u', D);
  assert.strictEqual(du.length, 1);
  assert.strictEqual(du[0].text, '');
  assert.strictEqual(du[0].t, Date.parse('2026-03-12T10:00:00Z'));
  assert.strictEqual(of(evs, 'a', D).length, 1);
  const eu = of(evs, 'u', E);
  assert.strictEqual(eu.length, 1);
  assert.strictEqual(eu[0].t, Date.parse('2026-02-01T07:30:00.500Z'));
  assert.strictEqual(eu[0].cwd, 'C:/old/project');
  assert.strictEqual(of(evs, 'a', E).length, 1);
});

test('命令行：无界面调用当派生会话，交互会话照常；空壳库退回转录', async () => {
  const { evs } = await runAll();
  const h = evs.filter((e) => e.sid === H);
  assert.ok(h.length > 0 && h.every((e) => e.sub));
  assert.ok(!h.some((e) => e.k === 'u'));
  assert.strictEqual(h.find((e) => e.k === 'a').in, 800);
  const iu = of(evs, 'u', I);
  assert.deepStrictEqual(
    iu.map((e) => [e.text, e.cwd]),
    [['你好', 'C:/Users/someone']]
  );
  assert.strictEqual(of(evs, 'a', I)[0].model, 'gemini-3.8-flash-high');
  assert.ok(!of(evs, 'a', I)[0].sub);
  const j = evs.filter((e) => e.sid === J);
  assert.deepStrictEqual(
    of(j, 'u').map((e) => e.text),
    ['交互里说的话']
  );
  assert.strictEqual(of(j, 'a')[0].model, 'claude-opus-5.5-high');
});

test('全部样例：人说的话、回复、令牌总数', async () => {
  const { evs } = await runAll();
  const u = evs.filter((e) => e.k === 'u' && !e.sub);
  assert.strictEqual(u.length, 2 + 1 + 1 + 1 + 1 + 1); // A2 C1 D1 E1 I1 J1
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 2 + 1 + 1 + 1 + 1 + 1 + 1 + 1); // A2 B1 C1 D1 E1 H1 I1 J1
  assert.strictEqual(
    a.reduce((s, e) => s + (e.in || 0), 0),
    1000 + 300 + 400 + 700 + 800 + 60 + 10
  );
  assert.ok(evs.every((e) => e.t > 9e11 && typeof e.sid === 'string'));
});

test('目录不存在时安静返回空', () => {
  assert.deepStrictEqual(src.find({ ...io, home: path.join(home, 'nope') }), []);
});
