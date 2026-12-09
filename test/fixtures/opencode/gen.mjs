// 生成 OpenCode 样例库（人工编造）。用法：node test/fixtures/opencode/gen.mjs
// 覆盖：正式表（session/message/part）、新版事件表（event）、子代理会话、401 失败请求、没完成的占位、
//      只有会话级累计令牌的会话（退路）、默认标题。
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'home', '.local', 'share', 'opencode');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'opencode.db');
for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
const db = new DatabaseSync(file);
db.exec(`
create table session (id text primary key, project_id text, parent_id text, slug text, directory text, title text, version text, cost real,
  tokens_input integer, tokens_output integer, tokens_reasoning integer, tokens_cache_read integer, tokens_cache_write integer,
  agent text, model text, time_created integer, time_updated integer);
create table message (id text primary key, session_id text, time_created integer, time_updated integer, data text);
create table part (id text primary key, message_id text, session_id text, time_created integer, time_updated integer, data text);
create table event (id text primary key, aggregate_id text, seq integer, type text, data text);
create table credential (id text, value text);
`);
const T = 1780000000000;
const S = db.prepare('insert into session values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
const M = db.prepare('insert into message values (?,?,?,?,?)');
const P = db.prepare('insert into part values (?,?,?,?,?,?)');
const E = db.prepare('insert into event values (?,?,?,?,?)');
const j = JSON.stringify;
const tok = (i, o, r, cr) => ({ input: i, output: o, reasoning: r, cache: { read: cr, write: 0 } });

// 会话 A：正式表，用户换过模型，第一次 401
S.run('ses_A', 'global', null, 'a', 'D:/demo/game', '小游戏', '1.19', 0, 999, 999, 999, 999, 0, 'build', j({ id: 'deepseek-v4.1-flash-free' }), T, T + 60000);
M.run('msg_u1', 'ses_A', T + 1000, T + 1000, j({ role: 'user', time: { created: T + 1000 }, model: { providerID: 'anthropic', modelID: 'claude-sonnet-4-6' } }));
P.run('prt_1', 'msg_u1', 'ses_A', T + 1001, T + 1001, j({ type: 'text', text: '做个贪吃蛇' }));
M.run('msg_a1', 'ses_A', T + 1100, T + 1100, j({ role: 'assistant', modelID: 'claude-sonnet-4-6', providerID: 'anthropic', tokens: tok(0, 0, 0, 0), time: { created: T + 1100, completed: T + 1200 }, error: { name: 'APIError', data: { statusCode: 401 } } }));
M.run('msg_u2', 'ses_A', T + 2000, T + 2000, j({ role: 'user', time: { created: T + 2000 }, model: { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' } }));
P.run('prt_2', 'msg_u2', 'ses_A', T + 2001, T + 2001, j({ type: 'text', text: '做个贪吃蛇' }));
P.run('prt_2s', 'msg_u2', 'ses_A', T + 2002, T + 2002, j({ type: 'text', text: '<文件内容>', synthetic: true }));
M.run('msg_a2', 'ses_A', T + 2100, T + 2100, j({ role: 'assistant', modelID: 'deepseek-v4.1-flash-free', tokens: tok(1000, 50, 300, 200), time: { created: T + 2100, completed: T + 9000 }, finish: 'tool-calls' }));
P.run('prt_3', 'msg_a2', 'ses_A', T + 2200, T + 2200, j({ type: 'reasoning', text: '想一想' }));
P.run('prt_4', 'msg_a2', 'ses_A', T + 2300, T + 2300, j({ type: 'tool', tool: 'write', callID: 'c1', state: { status: 'completed', input: { filePath: 'D:/demo/game/snake.js', content: 'a\nb\nc' }, time: { start: T + 2300, end: T + 2400 } } }));
P.run('prt_5', 'msg_a2', 'ses_A', T + 2500, T + 2500, j({ type: 'tool', tool: 'bash', callID: 'c2', state: { status: 'completed', input: { command: 'node snake.js' }, time: { start: T + 2500, end: T + 2600 } } }));
P.run('prt_6', 'msg_a2', 'ses_A', T + 8000, T + 8000, j({ type: 'text', text: '好了！' }));
P.run('prt_7', 'msg_a2', 'ses_A', T + 9000, T + 9000, j({ type: 'step-finish', tokens: tok(1000, 50, 300, 200) }));
// 没完成也没令牌的占位
M.run('msg_a3', 'ses_A', T + 9500, T + 9500, j({ role: 'assistant', modelID: 'deepseek-v4.1-flash-free', tokens: tok(0, 0, 0, 0), time: { created: T + 9500 } }));
P.run('prt_8', 'msg_a3', 'ses_A', T + 9600, T + 9600, j({ type: 'tool', tool: 'question', callID: 'c3', state: { status: 'running', input: { questions: [] }, time: { start: T + 9600 } } }));

// 会话 A 的子代理会话
S.run('ses_A_sub', 'global', 'ses_A', 'b', 'D:/demo/game', 'Child session - 2026-05-28T00:00:00.000Z', '1.19', 0, 0, 0, 0, 0, 0, 'explore', '{}', T + 3000, T + 4000);
M.run('msg_s1', 'ses_A_sub', T + 3000, T + 3000, j({ role: 'user', time: { created: T + 3000 } }));
P.run('prt_s1', 'msg_s1', 'ses_A_sub', T + 3000, T + 3000, j({ type: 'text', text: '主代理派的活' }));
M.run('msg_s2', 'ses_A_sub', T + 3100, T + 3100, j({ role: 'assistant', modelID: 'deepseek-v4.1-flash-free', tokens: tok(400, 10, 0, 0), time: { created: T + 3100, completed: T + 3500 } }));
P.run('prt_s2', 'msg_s2', 'ses_A_sub', T + 3200, T + 3200, j({ type: 'tool', tool: 'grep', callID: 's1', state: { status: 'completed', input: { pattern: 'x' }, time: { start: T + 3200 } } }));

// 会话 B：只在新版事件表里
const B = 'ses_B';
const ev = (seq, type, data) => E.run('evt_' + seq, B, seq, type, j(data));
ev(0, 'session.created.1', { sessionID: B, info: { id: B, directory: 'D:/demo/notes', title: 'New session - 2026-05-28T00:00:00.000Z', tokens: tok(0, 0, 0, 0), time: { created: T + 100000, updated: T + 100000 } } });
ev(1, 'message.updated.1', { sessionID: B, info: { id: 'msg_b1', sessionID: B, role: 'user', time: { created: T + 100100 } } });
ev(2, 'message.part.updated.1', { sessionID: B, part: { id: 'prt_b1', sessionID: B, messageID: 'msg_b1', type: 'text', text: '整理笔记' }, time: T + 100101 });
ev(3, 'message.updated.1', { sessionID: B, info: { id: 'msg_b2', sessionID: B, role: 'assistant', modelID: 'nemotron-3-ultra-free', tokens: tok(0, 0, 0, 0), time: { created: T + 100200 } } });
ev(4, 'message.updated.1', { sessionID: B, info: { id: 'msg_b2', sessionID: B, role: 'assistant', modelID: 'nemotron-3-ultra-free', tokens: tok(700, 70, 0, 100), time: { created: T + 100200, completed: T + 100900 } } });
ev(5, 'message.part.updated.1', { sessionID: B, part: { id: 'prt_b2', sessionID: B, messageID: 'msg_b2', type: 'text', text: '整理好了' }, time: T + 100800 });
ev(6, 'session.updated.1', { sessionID: B, info: { id: B, directory: 'D:/demo/notes', title: '笔记整理', tokens: tok(700, 70, 0, 100), time: { created: T + 100000, updated: T + 100900 } } });

// 会话 C：一条消息都没有，只有会话级累计 → 退路
S.run('ses_C', 'global', null, 'c', 'D:/demo/old', 'New session - 2026-05-28T00:00:00.000Z', '1.0', 0, 5000, 100, 0, 0, 0, 'build', j({ id: 'old-model' }), T + 200000, T + 260000);
// 会话 D：空壳，没有令牌
S.run('ses_D', 'global', null, 'd', 'D:/demo/old', 'New session - x', '1.0', 0, 0, 0, 0, 0, 0, 'build', '{}', T + 300000, T + 300000);

db.close();
console.log('ok');
