import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src, { humanText, parsePatch } from '../src/sources/codex.js';
import { hasZstd } from '../src/node/lines.js';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'codex', 'home');
const io = { home: HOME, plat: process.platform, env: {}, appData: HOME, localData: HOME, share: HOME, extra: [] };
const A = 'aaaaaaaa-0000-7000-8000-000000000001';

function run(file) {
  const evs = [];
  let bad = 0;
  const ctx = { state: {}, emit: (e) => evs.push(e), bad: () => bad++, bytes() {}, year: 2026 };
  return Promise.resolve(src.parse(file, ctx)).then(() => Object.assign(evs, { bad }));
}
const files = () => src.find(io);
const pick = (part) => files().find((f) => f.path.includes(part));
const sum = (evs, k) => evs.filter((e) => e.k === 'a').reduce((s, e) => s + (e[k] || 0), 0);

test('find：sessions 和 archived_sessions 都找，空文件跳过', () => {
  const fs = files();
  assert.strictEqual(fs.length, 4);
  assert.ok(fs.some((f) => f.path.endsWith('.zst')));
  assert.ok(fs.some((f) => f.path.includes('archived_sessions')));
});

test('普通会话：只认真人输入、累计令牌取差、工具去重', async () => {
  const evs = await run(pick('aaaaaaaa'));
  const u = evs.filter((e) => e.k === 'u');
  assert.deepStrictEqual(
    u.map((e) => e.text),
    ['修一下这个按钮', '第二句话']
  ); // 环境说明、AGENTS.md、代码审查模板都不算；附件清单剥掉
  assert.ok(u.every((e) => e.sid === A && e.cwd === 'D:\\proj\\demo'));

  const a = evs.filter((e) => e.k === 'a' && !e.more);
  assert.strictEqual(a.length, 3); // 重复的 token_count 和 info:null 都不算
  assert.deepStrictEqual(
    a.map((e) => e.model),
    ['gpt-5.5', 'gpt-5.5', 'gpt-5.4']
  );
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].out], [800, 200, 100]);
  assert.deepStrictEqual([a[1].in, a[1].cr, a[1].out, a[1].chars], [500, 1000, 150, 9]);
  assert.strictEqual(sum(evs, 'in'), 1800);
  assert.strictEqual(sum(evs, 'cr'), 2200);
  assert.strictEqual(sum(evs, 'out'), 400);
  const more = evs.filter((e) => e.k === 'a' && e.more);
  assert.strictEqual(more.length, 1);
  assert.strictEqual(more[0].chars, 2);
  assert.ok(evs.every((e) => !e.sub));

  const t = evs.filter((e) => e.k === 't');
  assert.strictEqual(t.length, 7);
  assert.strictEqual(t.filter((e) => e.name === 'shell_command').length, 1); // 和同 id 的执行条目只算一次
  assert.strictEqual(t[0].cmd, 'git status');
  const a1 = t.find((e) => e.file === 'D:/proj/demo/a.js');
  assert.deepStrictEqual([a1.act, a1.add, a1.del, a1.edit], ['edit', 2, 1, 1]);
  const b1 = t.find((e) => e.file === 'D:/proj/demo/b.js');
  assert.deepStrictEqual([b1.act, b1.add], ['write', 3]);
  const c1 = t.find((e) => e.file === 'D:/proj/demo/c.py');
  assert.deepStrictEqual([c1.add, c1.del], [1, 1]);
  // exec 外壳：有执行条目时以条目为准；没有时按代码补记
  assert.deepStrictEqual(
    t.filter((e) => e.act === 'run').map((e) => e.cmd),
    ['git status', 'npm test', 'ls -la']
  );
  assert.ok(t.some((e) => e.name === 'web__run' && e.act === 'web'));
  assert.ok(!t.some((e) => e.name === 'exec'));
});

test('程序调用（codex exec，压缩文件）：全部 sub，不算人话，坏行记一笔', { skip: !hasZstd }, async () => {
  const evs = await run(pick('bbbbbbbb'));
  assert.strictEqual(evs.bad, 1);
  assert.strictEqual(evs.filter((e) => e.k === 'u').length, 0);
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].in, a[0].out, a[0].model], [500, 50, 'gpt-5.3-codex']);
  const t = evs.filter((e) => e.k === 't');
  assert.strictEqual(t.length, 1);
  assert.strictEqual(t[0].cmd, 'rg foo');
  assert.ok(evs.every((e) => e.sub === true));
});

test('子代理分叉：抄来的父会话记录整段跳过，令牌从本会话算', async () => {
  const evs = await run(pick('cccccccc'));
  assert.strictEqual(evs.filter((e) => e.k === 'u').length, 0);
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].in, a[0].out, a[0].model, a[0].sid], [300, 30, 'gpt-5.4-mini', 'cccccccc-0000-7000-8000-000000000003']);
  const t = evs.filter((e) => e.k === 't');
  assert.strictEqual(t.length, 1);
  assert.strictEqual(t[0].cmd, 'cat x.txt');
  assert.ok(evs.every((e) => e.sub === true));
});

test('续写文件：会话编号归回原会话；第一条按它自己的单次用量记，不把原会话的累计值再算一遍', async () => {
  const evs = await run(pick('dddddddd'));
  const u = evs.filter((e) => e.k === 'u');
  assert.strictEqual(u.length, 1);
  assert.strictEqual(u[0].sid, A);
  const a = evs.filter((e) => e.k === 'a');
  assert.strictEqual(a.length, 2);
  assert.deepStrictEqual([a[0].in, a[0].cr, a[0].out], [200, 300, 40]); // 累计 4000 里 3500 是原会话的
  assert.deepStrictEqual([a[1].in, a[1].cr, a[1].out], [300, 700, 50]);
});

test('humanText / parsePatch 小工具', () => {
  assert.strictEqual(humanText([{ type: 'text', text: '<turn_aborted>\nThe user interrupted' }]), null);
  assert.strictEqual(humanText([{ type: 'text', text: '<heartbeat><automation_id>x</automation_id></heartbeat>' }]), null);
  assert.strictEqual(humanText([{ type: 'text', text: '# Context from my IDE setup:\n## Open tabs:\n- a.js\n## My request for Codex:\n你好' }]), '你好');
  assert.strictEqual(humanText([{ type: 'text', text: '<send_user_message_question_reply>选 B</send_user_message_question_reply>' }]), '选 B');
  assert.strictEqual(humanText([{ type: 'local_image', path: 'x.png' }]), '');
  const ps = parsePatch('*** Begin Patch\n*** Delete File: a.txt\n*** Update File: b.txt\n@@\n-1\n+2\n*** End Patch');
  assert.deepStrictEqual(
    ps.map((p) => [p.kind, p.file, p.add, p.del]),
    [
      ['Delete', 'a.txt', 0, 0],
      ['Update', 'b.txt', 1, 1],
    ]
  );
});
