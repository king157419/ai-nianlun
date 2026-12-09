// 生成 OpenCode 2 样例库（人工编造，照官方源码 anomalyco/opencode 的表结构：packages/core/src/session/sql.ts、
// migration 20261029002625_session_part.ts、packages/schema/src/session-message.ts）。用法：node test/fixtures/opencode2/gen.mjs
// 覆盖：升级后旧表留着冻住的快照（ses_OLD 两边都有，只能算一次）、只在旧表里的会话（ses_V1）、只在新表里的新会话（ses_NEW，
//      角色在 type 列、模型在 data.model.id、工具名在 name）、子代理会话、失败请求。
if (process.env.NODE_TEST_CONTEXT) process.exit(0);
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
create table session_v2 (id text primary key, project_id text not null, workspace_id text, parent_id text, fork_session_id text, fork_boundary text,
  slug text not null, directory text not null, path text, title text, version text not null, share_url text,
  summary_additions integer, summary_deletions integer, summary_files integer, summary_diffs text, metadata text,
  cost real not null default 0, tokens_input integer not null default 0, tokens_output integer not null default 0, tokens_reasoning integer not null default 0,
  tokens_cache_read integer not null default 0, tokens_cache_write integer not null default 0, revert text, permission text, agent text, model text,
  time_created integer not null, time_updated integer not null, time_busy integer, time_idle integer, time_viewed integer, idle_outcome text,
  time_compacting integer, time_archived integer, time_suspended integer, resume_attempts integer not null default 0);
create table session_message (id text primary key, session_id text not null, type text not null, seq integer not null,
  time_created integer not null, time_updated integer not null, data text not null);
create table session_part (message_id text not null, session_id text not null, ordinal integer not null, type text not null, call_id text,
  time_created integer not null, time_updated integer not null, data text not null, primary key (message_id, ordinal));
create table event (id text primary key, aggregate_id text, seq integer, type text, data text);
create table event_sequence (aggregate_id text primary key, seq integer);
`);
const T = 1780000000000;
const j = JSON.stringify;
const tok = (i, o, r, cr, cw = 0) => ({ input: i, output: o, reasoning: r, cache: { read: cr, write: cw } });
const S1 = db.prepare('insert into session values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
const M1 = db.prepare('insert into message values (?,?,?,?,?)');
const P1 = db.prepare('insert into part values (?,?,?,?,?,?)');
const S2 = db.prepare('insert into session_v2 (id, project_id, parent_id, slug, directory, title, version, tokens_input, tokens_output, model, time_created, time_updated) values (?,?,?,?,?,?,?,?,?,?,?,?)');
const M2 = db.prepare('insert into session_message values (?,?,?,?,?,?,?)');
const P2 = db.prepare('insert into session_part values (?,?,?,?,?,?,?,?)');

// ses_OLD：1.x 时的会话，升级时导入新表；旧表里的快照不能再算一遍
for (const [S, M, P] of [[S1, M1, P1]]) {
  S.run('ses_OLD', 'global', null, 'o', 'D:/demo/old', '旧会话', '1.19', 0, 0, 0, 0, 0, 0, 'build', j({ id: 'glm-5' }), T, T + 9000);
  M.run('msg_o1', 'ses_OLD', T + 1000, T + 1000, j({ role: 'user', time: { created: T + 1000 } }));
  P.run('prt_o1', 'msg_o1', 'ses_OLD', T + 1001, T + 1001, j({ type: 'text', text: '旧问题' }));
  M.run('msg_o2', 'ses_OLD', T + 1100, T + 1100, j({ role: 'assistant', modelID: 'glm-5', tokens: tok(300, 30, 0, 0), time: { created: T + 1100, completed: T + 1500 } }));
}
S2.run('ses_OLD', 'global', null, 'o', 'D:/demo/old', '旧会话', '1.19', 0, 0, j({ id: 'glm-5', providerID: 'zhipu' }), T, T + 9000);
M2.run('msg_o1', 'ses_OLD', 'user', 1, T + 1000, T + 1000, j({ text: '旧问题', time: { created: T + 1000 } }));
M2.run('msg_o2', 'ses_OLD', 'assistant', 2, T + 1100, T + 1100, j({ agent: 'build', model: { id: 'glm-5', providerID: 'zhipu' }, content: [], cost: 0.001, tokens: tok(300, 30, 0, 0), finish: 'stop', time: { created: T + 1100, completed: T + 1500 } }));

// ses_V1：只在旧表里（没导入的老会话）
S1.run('ses_V1', 'global', null, 'v', 'D:/demo/v1', '只在旧表', '1.19', 0, 0, 0, 0, 0, 0, 'build', '{}', T + 20000, T + 29000);
M1.run('msg_v1', 'ses_V1', T + 20000, T + 20000, j({ role: 'user', time: { created: T + 20000 } }));
P1.run('prt_v1', 'msg_v1', 'ses_V1', T + 20001, T + 20001, j({ type: 'text', text: '老问题' }));
M1.run('msg_v2', 'ses_V1', T + 20100, T + 20100, j({ role: 'assistant', modelID: 'kimi-k3', tokens: tok(100, 10, 0, 0), time: { created: T + 20100, completed: T + 20500 } }));

// ses_NEW：升级后的新会话，只在新表
const N = T + 100000;
S2.run('ses_NEW', 'global', null, 'n', 'D:/demo/new', '第二版的会话', '2.4.5', 0, 0, j({ id: 'claude-sonnet-5-5', providerID: 'anthropic', variant: 'high' }), N, N + 60000);
M2.run('msg_n1', 'ses_NEW', 'user', 1, N + 1000, N + 1000, j({ text: '写个时钟', files: [], agents: [], skills: [], time: { created: N + 1000 } }));
P2.run('msg_n1', 'ses_NEW', 0, 'text', null, N + 1001, N + 1001, j({ type: 'text', text: '写个时钟' }));
M2.run('msg_n2', 'ses_NEW', 'assistant', 2, N + 1100, N + 1100, j({ agent: 'build', model: { id: 'claude-sonnet-5-5', providerID: 'anthropic', variant: 'high' }, content: [], cost: 0.02, tokens: tok(1200, 80, 20, 5000, 300), finish: 'tool-calls', error: null, time: { created: N + 1100, firstToken: N + 1300, streamed: N + 4000, completed: N + 4100 } }));
P2.run('msg_n2', 'ses_NEW', 0, 'reasoning', null, N + 1200, N + 1200, j({ type: 'reasoning', text: '想想' }));
P2.run('msg_n2', 'ses_NEW', 1, 'tool', 'call_1', N + 1300, N + 1300, j({ type: 'tool', id: 'call_1', name: 'write', state: { status: 'completed', input: { filePath: 'D:/demo/new/clock.js', content: '1\n2' } }, time: { created: N + 1300, ran: N + 1310, completed: N + 1400 } }));
P2.run('msg_n2', 'ses_NEW', 2, 'tool', 'call_2', N + 1500, N + 1500, j({ type: 'tool', id: 'call_2', name: 'bash', state: { status: 'completed', input: { command: 'node clock.js' } }, time: { created: N + 1500, ran: N + 1510, completed: N + 1600 } }));
P2.run('msg_n2', 'ses_NEW', 3, 'text', null, N + 3900, N + 3900, j({ type: 'text', text: '好了' }));
// 失败请求：带 error、令牌为 0，不算回复
M2.run('msg_n3', 'ses_NEW', 'assistant', 3, N + 5000, N + 5000, j({ model: { id: 'claude-sonnet-5-5', providerID: 'anthropic' }, content: [], tokens: tok(0, 0, 0, 0), error: { name: 'APIError' }, time: { created: N + 5000, completed: N + 5100 } }));
// 子代理会话
S2.run('ses_NEW_sub', 'global', 'ses_NEW', 's', 'D:/demo/new', 'Child session - 2026-12-01T00:00:00.000Z', '2.4.5', 0, 0, '{}', N + 2000, N + 3000);
M2.run('msg_s1', 'ses_NEW_sub', 'user', 1, N + 2000, N + 2000, j({ text: '主代理派的活', time: { created: N + 2000 } }));
M2.run('msg_s2', 'ses_NEW_sub', 'assistant', 2, N + 2100, N + 2100, j({ model: { id: 'claude-haiku-5-5', providerID: 'anthropic' }, content: [], tokens: tok(400, 10, 0, 0), time: { created: N + 2100, completed: N + 2500 } }));
P2.run('msg_s2', 'ses_NEW_sub', 0, 'tool', 'call_s', N + 2200, N + 2200, j({ type: 'tool', id: 'call_s', name: 'grep', state: { status: 'completed', input: { pattern: 'x' } }, time: { created: N + 2200 } }));
db.close();
console.log('写好了', file);
