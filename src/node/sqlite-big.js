// 读可能很大的 SQLite 库（Cursor 的 state.vscdb 论坛上有 30–97 GB 的报告）。
// 小库照旧走 withDB（先抄副本再读，最稳）；库加上 -wal 超过 limit 字节时不抄了，
// 改成直接只读打开原库：file: URI 带 mode=ro&immutable=1，再加 readOnly 选项。
//   - mode=ro：不写任何东西；immutable=1：告诉 SQLite 文件不会变，不加锁、不建 -shm，
//     所以别家应用正在用也不会被锁住，我们也绝不会改动它。
//   - 代价：immutable 模式不读 -wal 里还没合并的最新内容，最近几分钟的对话可能漏掉；
//     对方正在写时偶尔读到半截页，会抛错，这时整个 fn 返回 undefined（调用方当作没读到）。
// 已在 Node 22.18 上验证 DatabaseSync 接受 file: URI 字符串并按只读打开。

import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { withDB } from './sqlite.js';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = createRequire(import.meta.url)('node:sqlite'));
} catch {
  DatabaseSync = null;
}

export const BIG_DB = 2 * 1024 * 1024 * 1024;

function sizeOf(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

function wrap(raw) {
  return {
    all(sql, ...params) {
      return raw.prepare(sql).all(...params);
    },
    each(sql, params, onRow) {
      const st = raw.prepare(sql);
      for (const row of st.iterate(...(params || []))) onRow(row);
    },
    tables() {
      return raw.prepare("select name from sqlite_master where type='table'").all().map((r) => r.name);
    },
    has(table) {
      return raw.prepare("select 1 from sqlite_master where type='table' and name=?").all(table).length > 0;
    },
  };
}

// 和 withDB 一样的用法：fn(db) 必须同步做完（返回 Promise 的话库会先被关掉）。
// 返回 fn 的结果；打不开返回 undefined。db 上多一个 big 字段，表示走的是只读直开。
export function withBigDB(file, fn, limit = BIG_DB) {
  const total = sizeOf(file) + sizeOf(file + '-wal');
  if (total <= limit) return withDB(file, (db) => fn(Object.assign(db, { big: false })));
  if (!DatabaseSync) return undefined;
  let raw = null;
  try {
    const u = pathToFileURL(file);
    u.search = '?mode=ro&immutable=1';
    raw = new DatabaseSync(u.href, { readOnly: true });
    return fn(Object.assign(wrap(raw), { big: true }));
  } catch {
    return undefined;
  } finally {
    try {
      if (raw) raw.close();
    } catch {}
  }
}
