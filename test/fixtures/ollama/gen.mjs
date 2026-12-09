// 生成 Ollama 桌面版样例库（人工编造）。用法：node test/fixtures/ollama/gen.mjs
// 表结构照官方仓库 ollama/ollama 的 app/store/database.go（当前第 16 版），本机真实库的结构和它一致。
// 覆盖：Go 写的带时区偏移、带纳秒的时间（"2006-01-02 15:04:05.999999999-07:00"）、带 T 的写法、列默认值写的不带时区 UTC、
//      工具调用（网页搜索、browser.*）、工具结果消息、模型没下载好时的空占位、没标题的对话；
//      attachments、settings、users 表里放了哨兵字符串，测试检查它们一个都没被读出来。
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'local', 'Ollama');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'db.sqlite');
for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
const db = new DatabaseSync(file);
db.exec(`
CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK (id = 1), device_id TEXT NOT NULL DEFAULT '', working_dir TEXT NOT NULL DEFAULT '', schema_version INTEGER NOT NULL DEFAULT 16);
CREATE TABLE chats (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, browser_state TEXT);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
  thinking TEXT NOT NULL DEFAULT '', stream BOOLEAN NOT NULL DEFAULT 0, model_name TEXT, model_cloud BOOLEAN, model_ollama_host BOOLEAN,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  thinking_time_start TIMESTAMP, thinking_time_end TIMESTAMP, tool_result TEXT, FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE);
CREATE INDEX idx_messages_chat_id ON messages(chat_id);
CREATE TABLE tool_calls (id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, type TEXT NOT NULL, function_name TEXT NOT NULL,
  function_arguments TEXT NOT NULL, function_result TEXT, FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE);
CREATE TABLE attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, filename TEXT NOT NULL, data BLOB NOT NULL);
CREATE TABLE users (name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', plan TEXT NOT NULL DEFAULT '', cached_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);
db.prepare('insert into settings (id, device_id, working_dir) values (1, ?, ?)').run('SENTINEL_DEVICE', 'SENTINEL_DIR');
db.prepare('insert into users (name, email, plan) values (?, ?, ?)').run('SENTINEL_USER', 'sentinel@example.invalid', 'free');

const C = db.prepare('insert into chats (id, title, created_at, browser_state) values (?, ?, ?, ?)');
const M = db.prepare('insert into messages (chat_id, role, content, thinking, stream, model_name, model_cloud, created_at, updated_at) values (?, ?, ?, ?, 0, ?, ?, ?, ?)');
const Mdef = db.prepare("insert into messages (chat_id, role, content, model_name) values (?, ?, ?, ?)");
const TC = db.prepare('insert into tool_calls (message_id, type, function_name, function_arguments, function_result) values (?, ?, ?, ?, ?)');
const id = (r) => Number(r.lastInsertRowid);

// 对话 1：本地模型，用了网页搜索
C.run('chat-1', '天气脚本', '2026-05-01 18:00:00.123456789+08:00', '{"SENTINEL_BROWSER":1}');
M.run('chat-1', 'user', '帮我写个天气脚本', '', null, null, '2026-05-01 18:00:01.5+08:00', '2026-05-01 18:00:01.5+08:00');
const m2 = id(M.run('chat-1', 'assistant', '先查一下接口。', 'SENTINEL_THINKING', 'gpt-oss:20b', 0, '2026-05-01 18:00:05.25+08:00', '2026-05-01 18:00:09+08:00'));
TC.run(m2, 'function', 'web_search', '{"query":"SENTINEL_ARGS"}', '"SENTINEL_RESULT"');
TC.run(m2, 'function', 'browser.open', '{"id":1}', null);
M.run('chat-1', 'tool', 'SENTINEL_TOOL_OUTPUT', '', null, null, '2026-05-01 18:00:06+08:00', '2026-05-01 18:00:06+08:00');
M.run('chat-1', 'assistant', '写好了', '', 'gpt-oss:20b', 0, '2026-05-01 18:00:20.999999+08:00', '2026-05-01 18:00:20.999999+08:00');
db.prepare('insert into attachments (message_id, filename, data) values (?, ?, ?)').run(m2, 'SENTINEL_FILE.txt', Buffer.from('SENTINEL_BLOB'));
// 列默认值写进去的时间：不带时区的 UTC（这里手动写成固定值，和 CURRENT_TIMESTAMP 的写法一样）
Mdef.run('chat-1', 'user', '再来一个', null);
db.exec("update messages set created_at = '2026-05-01 10:05:00', updated_at = '2026-05-01 10:05:00' where content = '再来一个'");
// 模型还没下载好时的空占位：不算回复
M.run('chat-1', 'assistant', '', '', 'qwen3:8b', 0, '2026-05-01 18:05:01-00:00', '2026-05-01 18:05:01-00:00');

// 对话 2：云端模型，没有标题，时间带 T
C.run('chat-2', '', '2026-05-02T09:00:00-07:00', null);
M.run('chat-2', 'user', '你好', '', null, null, '2026-05-02T09:00:00-07:00', '2026-05-02T09:00:00-07:00');
M.run('chat-2', 'assistant', 'hi', 'thinking', 'gpt-oss:120b-cloud', 1, '2026-05-02T09:00:03.000-07:00', '2026-05-02T09:00:03.000-07:00');
db.close();
for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true });
console.log('ok');
