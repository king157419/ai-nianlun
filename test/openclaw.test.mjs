import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import src, { stateDirs } from '../src/sources/openclaw.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const state = path.join(here, 'fixtures', 'openclaw', 'state');
const io = { home: path.join(here, 'fixtures', 'openclaw', '没有家'), plat: 'linux', env: { OPENCLAW_STATE_DIR: state }, appData: '', localData: '', extra: [] };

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

test('openclaw：找文件（新版库 + 旧版逐行，跳过归档和已删）', () => {
  const files = src.find(io);
  const names = files.map((f) => path.basename(f.path)).sort();
  assert.deepStrictEqual(names, ['openclaw-agent.sqlite', 's-legacy.jsonl', 's-sub.jsonl', 's-tg-topic-42.jsonl', 'sess-migrated.jsonl', 'x1.jsonl']);
  assert.strictEqual(new Set(files.map((f) => f.group)).size, 2); // 每个智能体一组
  assert.deepStrictEqual(src.find({ ...io, env: {} }), []); // 家目录下没有 .openclaw
});

test('openclaw：状态目录按官方环境变量', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-oc-'));
  try {
    for (const d of ['.openclaw', '.openclaw-work', '.clawdbot', 'custom']) fs.mkdirSync(path.join(tmp, d, 'agents'), { recursive: true });
    const base = { home: path.join(tmp, '别处'), env: {} };
    assert.deepStrictEqual(stateDirs(base), []);
    // OPENCLAW_HOME 替换家目录
    assert.deepStrictEqual(stateDirs({ ...base, env: { OPENCLAW_HOME: tmp } }).map((d) => path.basename(d)), ['.openclaw', '.clawdbot']);
    // 命名配置
    assert.deepStrictEqual(stateDirs({ ...base, env: { OPENCLAW_HOME: tmp, OPENCLAW_PROFILE: 'work' } }).map((d) => path.basename(d)), ['.openclaw-work', '.openclaw', '.clawdbot']);
    // 显式状态目录最优先；~ 展开；空值和 'undefined' 当没设
    assert.strictEqual(path.basename(stateDirs({ home: tmp, env: { OPENCLAW_STATE_DIR: '~/custom', OPENCLAW_PROFILE: 'undefined' } })[0]), 'custom');
    assert.deepStrictEqual(stateDirs({ home: tmp, env: { OPENCLAW_STATE_DIR: '  ', OPENCLAW_HOME: 'null' } }).map((d) => path.basename(d)), ['.openclaw', '.clawdbot']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('openclaw：事件数量和关键字段', async () => {
  const { evs, bad } = await runAll(src.find(io));
  const u = by(evs, 'u');
  const a = by(evs, 'a');
  // 人话：Telegram 两句（改写副本不算）、主会话一句（心跳/定时/系统标记不算）、迁移会话一句（只算一次）、
  // WhatsApp 两句（一句只有图片）、话题一句、helper 一句；定时任务会话和子代理不发 u
  assert.strictEqual(u.length, 8);
  assert.deepStrictEqual(by(evs, 'u', 'sess-tg').map((e) => e.text), ['明天提醒我交房租', '谢谢']); // 信封剥掉了
  assert.deepStrictEqual(by(evs, 'u', 'sess-main').map((e) => e.text), ['帮我查下天气，顺便改下配置']);
  assert.deepStrictEqual(by(evs, 'u', 's-legacy').map((e) => e.text), ['周末回家吃饭吗', '']);
  assert.strictEqual(by(evs, 'u', 'sess-migrated').length, 1);
  assert.strictEqual(by(evs, 'u', 'sess-cron').length, 0);
  assert.strictEqual(by(evs, 'u', 's-sub').length, 0);
  // 回复：每条助手消息一次（与 Claude Code 读取器同口径）；出错的空回复不算
  assert.strictEqual(a.length, 12);
  assert.strictEqual(by(evs, 'a', 'sess-tg').length, 3);
  assert.strictEqual(by(evs, 'a', 's-legacy').length, 1);
  assert.ok(by(evs, 'a', 'sess-cron').every((e) => e.sub));
  assert.ok(by(evs, 'a', 's-sub').every((e) => e.sub));
  // 令牌
  const tg = by(evs, 'a', 'sess-tg');
  assert.deepStrictEqual([tg[0].in, tg[0].out, tg[0].cr, tg[0].cw], [1000, 50, 2000, 100]);
  assert.strictEqual(tg[2].model, 'claude-sonnet-4-5'); // 消息没写模型，回退 model_change
  assert.strictEqual(by(evs, 'a', 's-legacy')[0].model, 'gpt-4.1'); // openai/ 前缀去掉
  const sum = (k) => a.reduce((s, e) => s + (e[k] || 0), 0);
  assert.strictEqual(sum('in'), 1000 + 1100 + 1200 + 500 + 800 + 900 + 300 + 100 + 400 + 50 + 70 + 10);
  // 时间：外层 ISO、内层毫秒（外层缺）、会话头兜底
  const T = Date.UTC(2026, 2, 10, 2, 0, 0);
  assert.strictEqual(tg[2].t, T + 6 * 60000);
  assert.strictEqual(by(evs, 'u', 'x1')[0].t, T + 400 * 60000);
  // 项目 = 渠道
  assert.ok(by(evs, 'u', 'sess-tg').every((e) => e.cwd === '渠道/telegram'));
  assert.strictEqual(by(evs, 'u', 'sess-main')[0].cwd, '渠道/feishu');
  assert.strictEqual(by(evs, 'u', 's-legacy')[0].cwd, '渠道/whatsapp');
  assert.strictEqual(by(evs, 'a', 'sess-cron')[0].cwd, '定时任务');
  assert.strictEqual(by(evs, 'u', 'x1')[0].cwd, '智能体/helper');
  // 动手
  const t = by(evs, 't');
  assert.deepStrictEqual(t.map((e) => e.act).sort(), ['edit', 'plan', 'read', 'run']);
  const ed = t.find((e) => e.act === 'edit');
  assert.deepStrictEqual([ed.file, ed.add, ed.del, ed.edit], ['config/app.yaml', 2, 1, 1]);
  assert.strictEqual(t.find((e) => e.act === 'run').cmd, 'curl -s wttr.in/Shanghai');
  assert.ok(t.find((e) => e.act === 'read').sub);
  // 标题
  assert.deepStrictEqual(by(evs, 's').map((e) => e.title).sort(), ['和小王的私聊', '家庭群']);
  // 坏记录：SQLite 里一行坏 JSON，JSONL 里一行坏
  assert.strictEqual(bad, 2);
  // 摘要、扩展注入、工具结果都没变成事件
  assert.ok(!evs.some((e) => e.text && /摘要|扩展注入|归档|已删/.test(e.text)));
});

test('openclaw：zstd 行能解开', async () => {
  const { evs } = await runAll(src.find(io).filter((f) => f.kind === 'sqlite'));
  assert.ok(by(evs, 'u', 'sess-tg').some((e) => e.text === '谢谢'));
});

test('openclaw：坏文件不抛错', async () => {
  const ctx = { state: {}, emit() {}, bad() {}, bytes() {}, year: 2026 };
  await src.parse({ path: path.join(state, '没有.jsonl'), kind: 'jsonl', agent: 'x', db: '', index: '' }, ctx);
  await src.parse({ path: path.join(state, '没有.sqlite'), kind: 'sqlite', agent: 'x', db: path.join(state, '没有.sqlite'), index: path.join(state, '没有.json') }, { ...ctx, state: {} });
});
