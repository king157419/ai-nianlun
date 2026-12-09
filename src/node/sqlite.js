// 读 SQLite 数据库。用 Node 自带的（22.5 以上才有），不装任何第三方包。
// 为了绝不碰坏、也不锁住别家应用正在用的库：先把库抄一份到临时目录，读那份副本。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = createRequire(import.meta.url)('node:sqlite'));
} catch {
  DatabaseSync = null;
}

export const hasSqlite = !!DatabaseSync;

// 打开 file 的副本，把库交给 fn(db)，结束后清理。打不开返回 undefined。
// db.all(sql, ...params) 取全部行；db.each(sql, params, onRow) 逐行；db.tables() 列出表名。
export function withDB(file, fn) {
  if (!DatabaseSync) return undefined;
  let tmp = null;
  let raw = null;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-'));
    const dst = path.join(tmp, 'copy.db');
    fs.copyFileSync(file, dst);
    for (const ext of ['-wal', '-shm']) {
      try {
        fs.copyFileSync(file + ext, dst + ext);
      } catch {}
    }
    raw = new DatabaseSync(dst);
    const db = {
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
    return fn(db);
  } catch {
    return undefined;
  } finally {
    try {
      if (raw) raw.close();
    } catch {}
    try {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    } catch {}
  }
}
