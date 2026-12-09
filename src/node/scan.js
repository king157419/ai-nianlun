// 总调度：找文件 → 分组 → 能用缓存的用缓存 → 其余分给多个进程并行读 → 合并
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { addEvent, mergeShard, newShard } from '../core/shard.js';
import { systemZone } from '../core/time.js';
import { h53 } from '../core/util.js';
import { sources } from '../sources/index.js';
import { cacheDir, places } from './io.js';
import { clockOf, runGroup } from './run.js';

const CACHE_V = 22; // 统计结构或读取器逻辑变了就加一，旧缓存自动作废

// 数据库旁边还没合并进去的那部分（-wal）也算进指纹，不然库正在写的时候缓存不更新
function walSize(p) {
  if (!/\.(db|sqlite3?|vscdb)$/i.test(p)) return '';
  try {
    return fs.statSync(p + '-wal').size;
  } catch {
    return '';
  }
}

// onGroup(src, bytes, cached)：一组文件读完（或从缓存拿到）时告诉界面，进度里逐家打勾用
export async function scan({ year, zone, only, extra = [], cache = true, onProgress = () => {}, onFound = () => {}, onGroup = () => {}, onBytes = () => {} } = {}) {
  const started = Date.now();
  zone = zone || systemZone();
  year = year || new Date().getFullYear();
  const io = places();
  io.extra = extra; // 用户手动指定的文件或目录（比如导出的压缩包）
  const opts = { year, zone };

  // 1. 找文件
  const groups = new Map();
  const found = [];
  for (const src of sources) {
    if (only && only.length && !only.includes(src.id)) continue;
    let files = [];
    try {
      files = (await src.find(io)) || [];
    } catch {
      files = [];
    }
    if (!files.length) continue;
    let bytes = 0;
    for (const f of files) {
      bytes += f.size || 0;
      const key = src.id + '\u0000' + (f.group || f.path);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { key, src: src.id, files: [], bytes: 0 }));
      g.files.push(f);
      g.bytes += f.size || 0;
    }
    found.push({ id: src.id, name: src.name, files: files.length, bytes });
  }
  onFound(found);

  // 2. 缓存：一组文件的大小和修改时间都没变，就直接用上次的结果
  const dir = path.join(cacheDir(), 'v' + CACHE_V, year + '_' + zone.replace(/[^\w+-]/g, '_'));
  const shards = new Map();
  const todo = [];
  let total = 0;
  let done = 0;
  for (const g of groups.values()) {
    g.files.sort((a, b) => a.btime - b.btime || (a.path < b.path ? -1 : 1));
    let fp = '';
    for (const f of g.files) fp += f.path + '|' + f.size + '|' + f.mtime + '|' + (f.fp || '') + '|' + walSize(f.path) + '\n';
    g.fp = h53(fp) + ':' + g.files.length;
    g.cacheFile = path.join(dir, h53(g.key).toString(36) + '.json');
    total += g.bytes;
    let hit = null;
    if (cache) {
      try {
        const c = JSON.parse(fs.readFileSync(g.cacheFile, 'utf8'));
        if (c.fp === g.fp) hit = c.shard;
      } catch {}
    }
    if (hit) {
      done += g.bytes;
      shards.set(g.key, hit);
      onGroup(g.src, g.bytes, true);
    } else todo.push(g);
  }
  const fromCache = done;
  const errors = [];
  onProgress(done, total);

  function finishGroup(g, shard) {
    shards.set(g.key, shard);
    onGroup(g.src, g.bytes, false);
    if (!cache) return;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(g.cacheFile, JSON.stringify({ fp: g.fp, shard }));
    } catch {}
  }

  // 3. 并行读
  const todoBytes = todo.reduce((s, g) => s + g.bytes, 0);
  const cpus = Math.max(1, (os.availableParallelism ? os.availableParallelism() : os.cpus().length) - 1);
  const nWorkers = todoBytes < 30 * 1024 * 1024 ? 0 : Math.min(cpus, 8, todo.length);
  if (!nWorkers) {
    for (const g of todo) {
      const shard = await runGroup(g, opts, (n) => {
        done += n;
        onBytes(g.src, n);
        onProgress(done, total);
      });
      finishGroup(g, shard);
    }
  } else {
    todo.sort((a, b) => b.bytes - a.bytes);
    const buckets = Array.from({ length: nWorkers }, () => ({ groups: [], bytes: 0 }));
    for (const g of todo) {
      let min = buckets[0];
      for (const b of buckets) if (b.bytes < min.bytes) min = b;
      min.groups.push(g);
      min.bytes += g.bytes;
    }
    const byKey = new Map(todo.map((g) => [g.key, g]));
    await Promise.all(
      buckets
        .filter((b) => b.groups.length)
        .map(
          (b) =>
            new Promise((resolve) => {
              const w = new Worker(new URL('./worker.js', import.meta.url), {
                workerData: { groups: b.groups.map((g) => ({ key: g.key, src: g.src, files: g.files })), opts },
              });
              w.on('message', (m) => {
                if (m.type === 'bytes') {
                  done += m.n;
                  if (m.src) onBytes(m.src, m.n);
                  onProgress(Math.min(done, total), total);
                } else if (m.type === 'group') finishGroup(byKey.get(m.key), m.shard);
                else if (m.type === 'done') resolve();
              });
              w.on('error', (e) => {
                errors.push(String((e && e.stack) || e));
                resolve();
              });
              w.on('exit', () => resolve());
            })
        )
    );
  }
  onProgress(total, total);

  // 4. 合并成每家一份
  const bySrc = {};
  for (const g of groups.values()) {
    const sh = shards.get(g.key);
    if (!sh) continue;
    if (!bySrc[g.src]) bySrc[g.src] = newShard(g.src);
    mergeShard(bySrc[g.src], sh);
  }
  // 5. 各家的收尾补充（比如 Claude 用输入历史补回被清理的月份）
  const clock = clockOf(zone);
  for (const src of sources) {
    const sh = bySrc[src.id];
    if (!sh || !src.after) continue;
    try {
      await src.after(sh, { emit: (ev) => addEvent(sh, ev, clock, year), io, year });
    } catch {}
  }
  return { year, zone, shards: bySrc, found, ms: Date.now() - started, bytes: total, fromCache, errors };
}
