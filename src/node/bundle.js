// 多台电脑合在一起看：在甲机器上导出一份「中间数据」（nianlun export），拿到乙机器上合并（nianlun --merge 文件）。
//
// 导出的是统计层已经累加好的数（每家一份 shard），不是聊天记录：
//   - 不带你说过的话：整句短话、常用词、第一句话 / 深夜那句 / 最长那句的原文都清掉，会话标题也去掉；
//     口头禅（句子里反复出现的说法）只带天数最多的前 200 个片段和它们的次数、出现在哪几天，不带原句；
//   - 不带代码：本来就只有增删行数；
//   - 路径只留最后一段：项目只留文件夹名（和报告里显示的一样），文件只留改得最多的 40 个的「项目名/文件名」；
//   - 会话编号换成摘要（同一个会话在两边算出来一样，好去重，但看不出原来的编号）。
// 模型名、工具名、命令名（git status 这一级）、日期、钟点分布、token 数原样带上，算报告要用。
//
// 合并规则：
//   - 同一台机器的导出只算一份（取最新的那份）；本机自己导出的文件不再加一遍；
//   - 同一个会话在两边都有，只算一次；一家的会话大半都重了，就当是同一份记录，整家跳过；
//   - 日子按日期合并：两台机器同一天都开工，开工天数只算一天。
import fs from 'node:fs';
import os from 'node:os';
import { h53 } from '../core/util.js';
import { projName, baseName } from '../core/stats.js';
import { mergeShard, pruneSay } from '../core/shard.js';

export const BUNDLE_KIND = 'ai-nianlun-export';
export const BUNDLE_V = 1;
const KEEP_FILES = 40;
export const KEEP_SAY = 200; // 口头禅片段只带天数最多的前 200 个

// 这台电脑的编号：机器名 + 用户目录 + 系统的摘要（文件里只写摘要和机器名，不写用户目录）
export function machineOf() {
  const name = os.hostname() || 'unknown';
  return { name, id: h53(name + '|' + os.homedir() + '|' + process.platform).toString(36), platform: process.platform };
}

export const sidKey = (k) => (String(k).startsWith('h:') ? String(k) : 'h:' + h53(String(k)).toString(36));
const projOf = (key) => (key ? projName(key) || '' : '');

// 一家的统计 → 能放进导出文件的样子（不改原对象）
export function cleanShard(sh) {
  const out = JSON.parse(JSON.stringify(sh));
  out.words = {};
  out.phrases = {};
  out.say = pruneSay(out.say || {}, KEEP_SAY);
  for (const k of ['first', 'firstGood', 'last', 'night', 'nightGood']) out[k] = null;
  if (out.longest) out.longest = { t: out.longest.t, len: out.longest.len, cjk: !!out.longest.cjk, text: '' };
  const sessions = {};
  for (const k in out.sessions || {}) {
    const s = out.sessions[k];
    sessions[sidKey(k)] = { ...s, cwd: projOf(s.cwd), title: '' };
  }
  out.sessions = sessions;
  const projects = {};
  for (const k in out.projects || {}) {
    const name = projOf(k);
    if (!name) continue;
    const p = out.projects[k];
    const x = projects[name];
    if (!x) projects[name] = p;
    else {
      // 两个不同路径的同名文件夹：合成一个（报告里本来就只显示名字）
      for (const f of ['u', 'a', 'tool', 'out']) x[f] += p[f];
      x.t0 = Math.min(x.t0, p.t0);
      x.t1 = Math.max(x.t1, p.t1);
      for (const d in p.days) x.days[d] = (x.days[d] || 0) + p.days[d];
    }
  }
  out.projects = projects;
  const files = {};
  for (const k in out.files || {}) {
    const v = out.files[k];
    const proj = projOf(v[3]);
    const key = (proj ? proj + '/' : '') + baseName(k);
    const x = files[key];
    if (x) {
      x[0] += v[0];
      x[1] += v[1];
      x[2] += v[2];
    } else {
      files[key] = [v[0], v[1], v[2], proj];
    }
  }
  // 文件名只留改得最多的 40 个（报告里「砸得最狠的文件」只用前 5 个，留富余给两边合并），其余的名字不带走
  const keep = Object.keys(files)
    .sort((a, b) => files[b][0] - files[a][0])
    .slice(0, KEEP_FILES);
  out.files = Object.fromEntries(keep.map((k) => [k, files[k]]));
  out.fileCount = keep.length;
  // 同一个文件一天里改了几次：键本来就是「日期|路径摘要」，不带名字；只留次数最多的 200 个（花絮只要最多的那一个）
  const fd = out.fday || {};
  out.fday = Object.fromEntries(
    Object.keys(fd)
      .sort((a, b) => fd[b] - fd[a])
      .slice(0, 200)
      .map((k) => [k, fd[k]])
  );
  out.notes = (out.notes || []).map((x) => ({ kind: x.kind, before: x.before, filled: x.filled }));
  return out;
}

export function makeBundle({ year, zone, shards }, { version = '', now = Date.now(), machine = machineOf() } = {}) {
  const out = {};
  for (const id in shards) out[id] = cleanShard(shards[id]);
  return {
    kind: BUNDLE_KIND,
    v: BUNDLE_V,
    note: 'AI 年轮导出的统计数字，不含聊天原文和代码。合并：nianlun --merge 这个文件 / AI Rings usage numbers (no chat text, no code). Merge with: nianlun --merge <file>',
    machine: { name: machine.name, id: machine.id, platform: machine.platform },
    createdAt: new Date(now).toISOString(),
    nianlun: version,
    year,
    zone,
    shards: out,
  };
}

// 读一个导出文件：格式不对、版本不认识都直说（抛出带中英文说明的错误，调用方显示）
export class BundleError extends Error {
  constructor(code, file, extra = '') {
    super(code + ': ' + file + (extra ? ' (' + extra + ')' : ''));
    this.code = code;
    this.file = file;
    this.extra = extra;
  }
}

export function parseBundle(text, file = '') {
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    throw new BundleError('notJSON', file);
  }
  if (!b || b.kind !== BUNDLE_KIND) throw new BundleError('notBundle', file);
  if (b.v !== BUNDLE_V) throw new BundleError('version', file, String(b.v));
  if (!b.shards || typeof b.shards !== 'object' || !b.machine || !b.machine.id || !b.year) throw new BundleError('broken', file);
  return b;
}

export function readBundle(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new BundleError('missing', file);
  }
  return parseBundle(text, file);
}

// 把几份导出并进本机的统计（就地改 shards）。返回 { machines 一共几台, used 用上的, skipped [{ file, why }], zones 对方时区和本机不一样的 }
export function mergeBundles(local, bundles, { machine = machineOf() } = {}) {
  const res = { machines: 1, used: [], skipped: [], zones: [], dupSources: [] };
  // 同一台机器只留最新的一份
  const latest = new Map();
  for (const b of bundles) {
    if (b.machine.id === machine.id) {
      res.skipped.push({ file: b.file || '', why: 'self', name: b.machine.name });
      continue;
    }
    if (b.year !== local.year) {
      res.skipped.push({ file: b.file || '', why: 'year', name: b.machine.name, year: b.year });
      continue;
    }
    const prev = latest.get(b.machine.id);
    if (prev) res.skipped.push({ file: (b.createdAt > prev.createdAt ? prev : b).file || '', why: 'older', name: b.machine.name });
    if (!prev || b.createdAt > prev.createdAt) latest.set(b.machine.id, b);
  }
  for (const b of latest.values()) {
    if (b.zone && b.zone !== local.zone) res.zones.push({ name: b.machine.name, zone: b.zone });
    for (const id in b.shards) {
      const add = JSON.parse(JSON.stringify(b.shards[id]));
      const mine = local.shards[id];
      if (mine) {
        // 会话去重：本机的会话编号也换成同样的摘要来比
        const seen = new Set(Object.keys(mine.sessions || {}).map(sidKey));
        const keys = Object.keys(add.sessions || {});
        const dup = keys.filter((k) => seen.has(k));
        if (keys.length && dup.length * 2 >= keys.length) {
          res.dupSources.push({ name: b.machine.name, src: id, n: dup.length });
          continue;
        }
        for (const k of dup) delete add.sessions[k];
        // 项目、文件按显示的名字并到本机已有的那一项上
        alignNames(mine, add);
        mergeShard(mine, add);
      } else local.shards[id] = add;
    }
    res.used.push({ file: b.file || '', name: b.machine.name, createdAt: b.createdAt, nianlun: b.nianlun });
  }
  res.machines = 1 + res.used.length;
  return res;
}

// 对方的项目只剩文件夹名：本机有同名项目的（显示名字一样），改成本机那个完整路径的键，合并后不出现两行同名
function alignNames(mine, add) {
  const byName = new Map();
  for (const k in mine.projects || {}) byName.set(projOf(k), k);
  const projects = {};
  for (const k in add.projects || {}) projects[byName.get(k) || k] = add.projects[k];
  add.projects = projects;
  const fileBy = new Map();
  for (const k in mine.files || {}) {
    const v = mine.files[k];
    const proj = projOf(v[3]);
    fileBy.set((proj ? proj + '/' : '') + baseName(k), k);
  }
  const files = {};
  for (const k in add.files || {}) {
    const v = add.files[k];
    const to = fileBy.get(k);
    files[to || k] = to ? [v[0], v[1], v[2], mine.files[to][3]] : v;
  }
  add.files = files;
}
