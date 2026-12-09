// OpenCode 和 CC Switch 对齐的几处口径（session_usage_opencode.rs，提交 39f1059d）：
// 第二版的压缩请求单独一行要算；没写完（没有 time.completed）的不算；新旧表并存时按消息编号合并、取更新的那份。
// 样例库在临时目录里现造，照官方表结构简化，没在真实第二版数据上验证过。
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import src from '../src/sources/opencode.js';
import { hasSqlite } from '../src/node/sqlite.js';

const skip = !hasSqlite && '这个 Node 没有 node:sqlite';

function makeHome() {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-oc-'));
  const dir = path.join(home, '.local', 'share', 'opencode');
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'opencode.db'));
  db.exec(`create table session (id text primary key, parent_id text, directory text, title text, time_created integer, time_updated integer);
    create table message (id text primary key, session_id text, time_created integer, time_updated integer, data text);
    create table session_v2 (id text primary key, parent_id text, directory text, title text, time_created integer, time_updated integer, model text);
    create table session_message (id text primary key, session_id text, type text, seq integer, time_created integer, time_updated integer, data text);`);
  const T = Date.parse('2026-06-01T10:00:00Z');
  const tok = (input, output, read = 0) => ({ input, output, reasoning: 0, cache: { read, write: 0 } });
  const ins = (table, row) => {
    const ks = Object.keys(row);
    db.prepare(`insert into ${table} (${ks.join(',')}) values (${ks.map(() => '?').join(',')})`).run(...ks.map((k) => (typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k])));
  };
  ins('session', { id: 'ses_A', directory: 'D:/a', title: 'A', time_created: T, time_updated: T + 9000 });
  ins('session_v2', { id: 'ses_A', directory: 'D:/a', title: 'A', time_created: T, time_updated: T + 9000, model: { id: 'glm-5' } });
  // m1：迁移前的旧副本（输入 100），新表里是写完整的（输入 150）
  ins('message', { id: 'm1', session_id: 'ses_A', time_created: T + 1000, time_updated: T + 1100, data: { role: 'assistant', modelID: 'glm-5', tokens: tok(100, 10), time: { created: T + 1000 } } });
  ins('session_message', { id: 'm1', session_id: 'ses_A', type: 'assistant', seq: 1, time_created: T + 1000, time_updated: T + 1500, data: { model: { id: 'glm-5' }, tokens: tok(150, 10), time: { created: T + 1000, completed: T + 1500 } } });
  // m2：迁移后又用 1.x 写的，只在旧表
  ins('message', { id: 'm2', session_id: 'ses_A', time_created: T + 5000, time_updated: T + 5500, data: { role: 'assistant', modelID: 'glm-5', tokens: tok(200, 20), time: { created: T + 5000, completed: T + 5500 } } });
  // m3：压缩上下文那次请求
  ins('session_message', { id: 'm3', session_id: 'ses_A', type: 'compaction', seq: 3, time_created: T + 3000, time_updated: T + 3500, data: { model: { id: 'glm-5' }, status: 'completed', tokens: tok(3000, 400, 1000), time: { created: T + 3000 } } });
  // m4：没写完的半截
  ins('session_message', { id: 'm4', session_id: 'ses_A', type: 'assistant', seq: 4, time_created: T + 8000, time_updated: T + 8000, data: { model: { id: 'glm-5' }, tokens: tok(999, 1), time: { created: T + 8000 } } });
  db.close();
  return home;
}

test('OpenCode 与 CC Switch 同口径：压缩请求算、半截不算、新旧表按编号合并', { skip }, async () => {
  const home = makeHome();
  const io = { home, plat: process.platform, env: {}, appData: home, localData: home, share: path.join(home, '.local', 'share'), extra: [] };
  const evs = [];
  for (const f of src.find(io)) await src.parse(f, { state: {}, emit: (e) => evs.push(e), bad() {}, bytes() {}, year: 2026 });
  const a = evs.filter((e) => e.k === 'a').sort((x, y) => x.t - y.t);
  assert.deepStrictEqual(a.map((e) => [e.in, e.out, e.cr]), [
    [150, 10, 0],
    [3000, 400, 1000],
    [200, 20, 0],
  ]);
  fs.rmSync(home, { recursive: true, force: true });
});
