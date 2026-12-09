// 生成 OpenClaw 样例（全部人工编造）。用法：node test/fixtures/openclaw/make.mjs
// 产物：test/fixtures/openclaw/state/agents/<agentId>/…，测试时把 OPENCLAW_STATE_DIR 指到 state。
// 结构照官方文档和 pi 会话格式：新版 agent/openclaw-agent.sqlite（transcript_events + session_nodes），
// 旧版 sessions/*.jsonl + sessions.json。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';


// node --test 会把 test/ 下所有 .mjs 都当测试跑；生成脚本只在手动运行时干活，免得测试途中改写样例
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const here = path.dirname(fileURLToPath(import.meta.url));
const state = path.join(here, 'state');
fs.rmSync(state, { recursive: true, force: true });

const T = Date.UTC(2026, 2, 10, 2, 0, 0);
const min = 60000;
const iso = (t) => new Date(t).toISOString();
const usage = (i, o, cr = 0, cw = 0) => ({ input: i, output: o, cacheRead: cr, cacheWrite: cw, totalTokens: i + o + cr + cw, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.001 } });
let n = 0;
const id = () => (++n).toString(16).padStart(8, '0');
function msg(t, role, content, extra = {}) {
  const { outer = {}, ...m } = extra;
  return { type: 'message', id: id(), parentId: null, timestamp: iso(t), ...outer, message: { role, content, timestamp: t, ...m } };
}
const header = (sid, t) => ({ type: 'session', version: 3, id: sid, timestamp: iso(t), cwd: '/home/demo/.openclaw/workspace' });

// ---------- 新版 SQLite（智能体 main） ----------
const mainDir = path.join(state, 'agents', 'main');
fs.mkdirSync(path.join(mainDir, 'agent'), { recursive: true });
const db = new DatabaseSync(path.join(mainDir, 'agent', 'openclaw-agent.sqlite'));
db.exec('CREATE TABLE transcript_events (session_id TEXT NOT NULL, seq INTEGER NOT NULL, event_json TEXT, created_at INTEGER NOT NULL, event_zstd BLOB, PRIMARY KEY (session_id, seq))');
db.exec('CREATE TABLE session_nodes (session_key TEXT PRIMARY KEY, entry_json TEXT NOT NULL)');
const ins = db.prepare('INSERT INTO transcript_events (session_id, seq, event_json, created_at, event_zstd) VALUES (?, ?, ?, ?, ?)');
function rows(sid, events) {
  events.forEach((e, i) => {
    const created = T + i * 1000;
    if (e && e.__zstd) ins.run(sid, i, null, created, zlib.zstdCompressSync(Buffer.from(JSON.stringify(e.ev))));
    else ins.run(sid, i, typeof e === 'string' ? e : JSON.stringify(e), created, null);
  });
}
const node = db.prepare('INSERT INTO session_nodes (session_key, entry_json) VALUES (?, ?)');
node.run('agent:main:telegram:direct:123', JSON.stringify({ sessionId: 'sess-tg', chatType: 'direct', displayName: '和小王的私聊', deliveryContext: { channel: 'telegram', to: '123' }, updatedAt: T }));
node.run('agent:main:main', JSON.stringify({ sessionId: 'sess-main', chatType: 'direct', lastChannel: 'feishu', updatedAt: T }));
node.run('cron:job-1', JSON.stringify({ sessionId: 'sess-cron', updatedAt: T }));
node.run('agent:main:main-old', '这不是 JSON');

// 会话 1：Telegram 私聊。信封、工具、zstd 行、缺外层时间、改写副本、坏行
const tgUser2 = msg(T + 5 * min, 'user', [{ type: 'text', text: '谢谢' }]);
rows('sess-tg', [
  header('sess-tg', T),
  { type: 'model_change', id: id(), parentId: null, timestamp: iso(T), provider: 'anthropic', modelId: 'claude-sonnet-4-5' },
  msg(T + 1 * min, 'user', [{ type: 'text', text: '[Telegram 小王 (@xw) id:123 +1m 2026-03-10 10:01 UTC] 明天提醒我交房租' }]),
  msg(T + 2 * min, 'assistant', [{ type: 'text', text: '好的，' }, { type: 'toolCall', id: 'c1', name: 'cron', arguments: { action: 'add', at: '明天 9:00' } }], { model: 'claude-sonnet-4-5', provider: 'anthropic', usage: usage(1000, 50, 2000, 100), stopReason: 'toolUse' }),
  msg(T + 2 * min, 'toolResult', [{ type: 'text', text: 'ok' }], { toolCallId: 'c1', toolName: 'cron', isError: false }),
  msg(T + 3 * min, 'assistant', [{ type: 'text', text: '已设好明早九点的提醒。' }], { model: 'claude-sonnet-4-5', usage: usage(1100, 30, 3000, 0), stopReason: 'stop' }),
  { __zstd: true, ev: tgUser2 },
  // 外层没有 timestamp，只有内层毫秒；也没有 model（回退到 model_change）
  (() => {
    const e = msg(T + 6 * min, 'assistant', [{ type: 'text', text: '不客气' }], { usage: usage(1200, 5) });
    delete e.timestamp;
    return e;
  })(),
  // 改写时重新追加的副本（指向会话里那条「谢谢」），不能再算
  { ...msg(T + 5 * min, 'user', [{ type: 'text', text: '谢谢' }]), supersedesEntryId: tgUser2.id },
  '{"type":"message","message":',
  { type: 'compaction', id: id(), parentId: null, timestamp: iso(T + 7 * min), summary: '摘要不算', firstKeptEntryId: 'x', tokensBefore: 9000 },
  { type: 'custom_message', id: id(), parentId: null, timestamp: iso(T + 7 * min), customType: 'note', content: '扩展注入，不算', display: false },
]);

// 会话 2：主会话（飞书）。心跳、定时任务、带来源标记的系统消息都不算人话；跑命令、改文件
rows('sess-main', [
  header('sess-main', T + 60 * min),
  msg(T + 61 * min, 'user', 'Read HEARTBEAT.md if it exists. If nothing needs attention, reply HEARTBEAT_OK.'),
  msg(T + 61 * min, 'assistant', [{ type: 'text', text: 'HEARTBEAT_OK' }], { model: 'gpt-5.2', provider: 'openai', usage: usage(500, 3) }),
  msg(T + 62 * min, 'user', [{ type: 'text', text: '[cron:job-2 早报] 汇总今天的新闻' }]),
  msg(T + 63 * min, 'user', [{ type: 'text', text: '系统自动发来的检查' }], { provenance: { kind: 'heartbeat' } }),
  msg(T + 64 * min, 'user', [{ type: 'text', text: '帮我查下天气，顺便改下配置' }]),
  msg(T + 65 * min, 'assistant', [
    { type: 'toolCall', id: 'c2', name: 'exec', arguments: { command: 'curl -s wttr.in/Shanghai' } },
    { type: 'toolCall', id: 'c3', name: 'edit', arguments: { path: 'config/app.yaml', oldText: 'a: 1', newText: 'a: 2\nb: 3' } },
  ], { model: 'gpt-5.2', usage: usage(800, 40) }),
  msg(T + 66 * min, 'assistant', [{ type: 'text', text: '上海晴，配置已改。' }], { model: 'gpt-5.2', usage: usage(900, 20) }),
]);

// 会话 3：定时任务会话（cron:），整段不算人话、不算会话数，令牌照算
rows('sess-cron', [
  header('sess-cron', T + 120 * min),
  msg(T + 120 * min, 'user', '生成今日早报'),
  msg(T + 121 * min, 'assistant', [{ type: 'text', text: '早报如下……' }], { model: 'gpt-5.2', usage: usage(300, 200) }),
]);

// 会话 4：已迁移进 SQLite，同名 JSONL 还留着（不能重复算）
const migrated = [
  header('sess-migrated', T + 180 * min),
  msg(T + 181 * min, 'user', '迁移前的老对话'),
  msg(T + 182 * min, 'assistant', [{ type: 'text', text: '收到' }], { model: 'claude-sonnet-4-5', usage: usage(100, 10) }),
];
rows('sess-migrated', migrated);
db.close();

// ---------- 旧版 JSONL（同一个智能体 main） ----------
const sess = path.join(mainDir, 'sessions');
fs.mkdirSync(path.join(sess, 'session-sqlite-import-archive'), { recursive: true });
const jl = (file, events) => fs.writeFileSync(path.join(sess, file), events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n') + '\n');
fs.writeFileSync(
  path.join(sess, 'sessions.json'),
  JSON.stringify({
    'agent:main:whatsapp:group:999': { sessionId: 's-legacy', chatType: 'group', subject: '家庭群', lastChannel: 'whatsapp', updatedAt: T },
    'agent:main:subagent:abc': { sessionId: 's-sub', updatedAt: T },
    'agent:main:main': { sessionId: 'sess-main', lastChannel: 'feishu' },
  })
);
jl('s-legacy.jsonl', [
  header('s-legacy', T + 240 * min),
  msg(T + 241 * min, 'user', [{ type: 'text', text: '[WhatsApp 妈妈 +86 2026-03-10 14:01] 周末回家吃饭吗' }]),
  msg(T + 242 * min, 'assistant', [{ type: 'text', text: '我帮你回复：回。' }], { model: 'openai/gpt-4.1', usage: usage(400, 12) }),
  '这一行坏了',
  msg(T + 243 * min, 'user', [{ type: 'image', data: '...', mimeType: 'image/png' }]),
  msg(T + 244 * min, 'assistant', [], { model: 'openai/gpt-4.1', stopReason: 'error', errorMessage: 'rate limit' }),
]);
jl('sess-migrated.jsonl', migrated);
jl('s-tg-topic-42.jsonl', [
  header('s-tg', T + 300 * min),
  msg(T + 301 * min, 'user', '话题里的问题'),
  msg(T + 302 * min, 'assistant', [{ type: 'text', text: '话题里的回答' }], { model: 'claude-sonnet-4-5', usage: usage(50, 5) }),
]);
jl('s-sub.jsonl', [
  header('s-sub', T + 320 * min),
  msg(T + 320 * min, 'user', '主代理派的子任务'),
  msg(T + 321 * min, 'assistant', [{ type: 'toolCall', id: 'c9', name: 'read', arguments: { path: 'notes.md' } }], { model: 'claude-sonnet-4-5', usage: usage(70, 7) }),
]);
// 已归档 / 已改名的旧文件：不该读
jl('session-sqlite-import-archive/sess-old.jsonl', [header('sess-old', T), msg(T, 'user', '归档的，不读')]);
fs.writeFileSync(path.join(sess, 'sess-old2.jsonl.deleted.1767225600000'), JSON.stringify(msg(T, 'user', '已删的，不读')) + '\n');

// ---------- 只有旧版、没有索引的智能体 ----------
const lo = path.join(state, 'agents', 'helper', 'sessions');
fs.mkdirSync(lo, { recursive: true });
fs.writeFileSync(
  path.join(lo, 'x1.jsonl'),
  [
    header('x1', T + 400 * min),
    // 外层、内层都没有时间：回退到会话头时间
    { type: 'message', id: 'm1', parentId: null, message: { role: 'user', content: '没有时间戳的一句' } },
    { type: 'message', id: 'm2', parentId: 'm1', message: { role: 'assistant', content: [{ type: 'text', text: '回答' }], model: 'deepseek-chat', usage: { input: 10, output: 2 } } },
    // 完全不是消息的行
    { type: 'thinking_level_change', id: 'm3', parentId: 'm2', thinkingLevel: 'high' },
  ]
    .map((e) => JSON.stringify(e))
    .join('\n') + '\n'
);
console.log('openclaw 样例已生成：', state);
