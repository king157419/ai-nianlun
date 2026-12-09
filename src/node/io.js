// 找文件用的小工具：各系统下的常见位置、递归列目录。只读，绝不改动任何东西。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function places() {
  const home = os.homedir();
  const plat = process.platform;
  const env = process.env;
  // 「应用数据」目录：Windows 是 AppData\Roaming，苹果是 Library/Application Support，Linux 是 ~/.config
  let appData;
  let localData;
  if (plat === 'win32') {
    appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    localData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  } else if (plat === 'darwin') {
    appData = path.join(home, 'Library', 'Application Support');
    localData = appData;
  } else {
    appData = env.XDG_CONFIG_HOME || path.join(home, '.config');
    localData = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  }
  return { home, plat, env, appData, localData, share: env.XDG_DATA_HOME || path.join(home, '.local', 'share') };
}

export function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function statOf(p) {
  try {
    const s = fs.statSync(p);
    return { path: p, size: s.size, mtime: Math.floor(s.mtimeMs), btime: Math.floor(s.birthtimeMs || s.mtimeMs), dir: s.isDirectory() };
  } catch {
    return null;
  }
}

// 递归列出 dir 下的文件。keep(相对路径, 名字) 返回 true 才收；skipDir(名字) 返回 true 就不进这个目录。
export function walk(dir, { keep = () => true, skipDir = () => false, maxDepth = 12 } = {}) {
  const out = [];
  const stack = [[dir, 0]];
  while (stack.length) {
    const [cur, depth] = stack.pop();
    let ents;
    try {
      ents = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of ents) {
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (depth < maxDepth && !skipDir(e.name, full)) stack.push([full, depth + 1]);
      } else if (e.isFile()) {
        if (!keep(full, e.name)) continue;
        const st = statOf(full);
        if (st) out.push(st);
      }
    }
  }
  return out;
}

export function listDirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

export function readJSON(p, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

export function cacheDir() {
  const { plat, home, env, localData } = places();
  const base = plat === 'win32' ? localData : plat === 'darwin' ? path.join(home, 'Library', 'Caches') : env.XDG_CACHE_HOME || path.join(home, '.cache');
  return path.join(base, 'ai-nianlun');
}

// 用户手动指定的路径（命令行 --path，或图形版里拖进来的）：目录就展开成里面的文件
export function extraFiles(io, keep = () => true) {
  const out = [];
  for (const p of io.extra || []) {
    const st = statOf(p);
    if (!st) continue;
    if (st.dir) out.push(...walk(p, { keep: (full, name) => keep(full, name), maxDepth: 6 }));
    else if (keep(st.path, path.basename(st.path))) out.push(st);
  }
  return out;
}
