import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src from '../src/sources/pi.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pi');
const home = path.join(dir, 'home');
const ioOf = (env = {}) => ({ home, plat: process.platform, env, appData: home, localData: home, share: home, extra: [] });
const ENV = { PI_CODING_AGENT_SESSION_DIR: path.join(dir, 'custom') };
const A = '11111111-aaaa-4aaa-8aaa-000000000001';
const B = '22222222-bbbb-4bbb-8bbb-000000000002';
const C = '33333333-cccc-4ccc-8ccc-000000000003';

async function runAll(env = ENV) {
  // 和 scan.js 一样：同组文件按创建时间排（读取器把文件名里的时间放进了 btime）
  const files = src.find(ioOf(env)).sort((a, b) => a.btime - b.btime || (a.path < b.path ? -1 : 1));
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  for (const f of files) await src.parse(f, ctx);
  return { files, evs, bad };
}

test('pi：默认目录按工作目录分子目录；自定义会话目录是平的；只认 .jsonl，不碰登录文件', async () => {
  const plain = src.find(ioOf());
  assert.strictEqual(plain.length, 2);
  const { files } = await runAll();
  assert.strictEqual(files.length, 3);
  assert.ok(files.every((f) => f.group === 'pi' && f.path.endsWith('.jsonl')));
  assert.ok(!files.some((f) => /auth|settings/.test(path.basename(f.path))));
  // 文件名里的时间当创建时间，原会话排在分叉出来的前面
  assert.deepStrictEqual(files.map((f) => new Date(f.btime).toISOString()), ['2026-03-01T08:00:00.000Z', '2026-03-02T08:00:00.000Z', '2026-04-01T10:00:00.000Z']);
});

test('pi：PI_CODING_AGENT_DIR 换了代理目录也能找到（会展开 ~）', () => {
  const elsewhere = path.join(dir, 'nobody');
  assert.strictEqual(src.find({ ...ioOf(), home: elsewhere }).length, 0);
  assert.strictEqual(src.find({ ...ioOf({ PI_CODING_AGENT_DIR: path.join(home, '.pi', 'agent') }), home: elsewhere }).length, 2);
  assert.strictEqual(src.find({ ...ioOf({ PI_CODING_AGENT_DIR: '~/agent' }), home: path.join(home, '.pi') }).length, 2);
});

test('pi：只有人打的字算人话；技能正文去掉；系统消息、扩展注入、人自己跑的命令都不算', async () => {
  const { evs, bad } = await runAll();
  assert.strictEqual(bad, 1); // 写到一半的那一行
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(u.map((e) => [e.sid, e.text]), [
    [A, '做个贪吃蛇'],
    [A, '顺便加个计分'],
    [A, '换个思路'],
    [B, '再分叉一下'],
    [C, 'hello'],
  ]);
  assert.strictEqual(u[0].cwd, 'D:\\demo\\game');
  assert.strictEqual(u[0].t, Date.parse('2026-03-01T08:00:01.000Z'));
  assert.strictEqual(u[3].cwd, 'D:\\demo\\fork');
  assert.strictEqual(u[4].cwd, '/home/demo/notes');
});

test('pi：每条助手消息算一次回复，报错占位不算；分叉文件抄来的行不重复算；各分支都算', async () => {
  const { evs } = await runAll();
  const a = evs.filter((e) => e.k === 'a' && !e.more);
  assert.deepStrictEqual(
    a.map((e) => [e.sid, e.model, e.in, e.out, e.cr, e.cw, e.chars]),
    [
      [A, 'claude-sonnet-4-5', 1000, 300, 200, 50, 3],
      [A, 'claude-sonnet-4-5', 100, 50, 1200, 0, 0],
      [A, 'gpt-5.5', 500, 20, 0, 0, 3], // reasoning 已经含在 output 里，不再加
      [A, 'gpt-5.5', 30, 3, 0, 0, 1],
      [B, 'claude-sonnet-4-5', 10, 5, 0, 0, 1],
      [C, 'claude-haiku-4-5', 9, 3, 0, 0, 3],
    ]
  );
  assert.strictEqual(a[0].cw1h, 20);
  assert.ok(!evs.some((e) => e.cost != null)); // 不用 Pi 自己记的钱，统一按价目表折算
});

test('pi：usage 行、压缩和分支摘要的用量、工具里的用量：令牌照算，不算回复', async () => {
  const { evs } = await runAll();
  const more = evs.filter((e) => e.k === 'a' && e.more);
  assert.deepStrictEqual(
    more.map((e) => [e.model, e.in, e.out, e.cr]),
    [
      ['claude-sonnet-4-5', 40, 4, 0],
      ['gpt-5.5', 70, 7, 0],
      ['claude-sonnet-4-5', 0, 0, 5000],
      ['gpt-5.5', 3000, 400, 0],
    ]
  );
  assert.ok(more.every((e) => e.sid === A && e.chars === 0));
});

test('pi：内置工具归类，改文件按 edits 数增删行，跑命令带命令', async () => {
  const { evs } = await runAll();
  const t = evs.filter((e) => e.k === 't');
  assert.deepStrictEqual(t.map((e) => [e.name, e.act]), [
    ['write', 'write'],
    ['bash', 'run'],
    ['edit', 'edit'],
    ['read', 'read'],
  ]);
  assert.deepStrictEqual([t[0].file, t[0].add, t[0].edit], ['snake.js', 3, 1]);
  assert.strictEqual(t[1].cmd, 'node snake.js');
  assert.deepStrictEqual([t[2].file, t[2].add, t[2].del], ['snake.js', 3, 3]);
});

test('pi：会话名来自 session_info；没有新内容的会话不发标题', async () => {
  const { evs } = await runAll();
  const s = evs.filter((e) => e.k === 's');
  assert.deepStrictEqual(s.map((e) => [e.sid, e.title]), [[A, '贪吃蛇']]);
});
