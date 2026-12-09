// 对账：把年轮的数和本机 CC Switch（github.com/farion1231/cc-switch）记下的数按工具、按模型并排比，
// 说清两边差在哪。CC Switch 的数据库 ~/.cc-switch/cc-switch.db 里还有账号和密钥：
// 这里只读和用量有关的两张表 proxy_request_logs（近 30 天左右的逐条记录）、usage_daily_rollups（更早的按天汇总），
// 别的表一概不碰；也和别处一样先把库抄到临时目录再读，绝不写原件。
// 两张表的口径照 CC Switch 源码（提交 39f1059d）：
//   - input_token_semantics：0 旧数据、1 input 里含缓存读写（Codex 等）、2 已经是新输入；
//     新输入的算法照 services/sql_helpers.rs 的 fresh_input_sql。
//   - 折合费用 total_cost_usd 是写进去那一刻按当时的价算的，以后不重算。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { modelKey } from '../core/model.js';
import { priceOf, usdOf } from '../core/price.js';
import { makeClock, systemZone } from '../core/time.js';
import { sourceById } from '../sources/index.js';
import { places } from './io.js';
import { withDB } from './sqlite.js';

// CC Switch 的 app_type → 年轮的读取器。只比读法逐条核对过的三家（见 docs 和 README「和 CC Switch 对不上怎么办」）。
export const APPS = [
  ['claude', 'claude'],
  ['codex', 'codex'],
  ['opencode', 'opencode'],
];
const CACHE_INCLUSIVE = new Set(['codex', 'gemini', 'grokbuild', 'agy']); // sql_helpers.rs CACHE_INCLUSIVE_APP_TYPES

export function ccswitchDB(home = os.homedir()) {
  return path.join(home, '.cc-switch', 'cc-switch.db');
}

// 一行的新输入（照 fresh_input_sql）
export function freshInput(app, sem, input, cr, cw) {
  if (sem === 2) return input;
  if (CACHE_INCLUSIVE.has(app) && sem === 1 && input >= cr + cw) return input - cr - cw;
  if (CACHE_INCLUSIVE.has(app) && sem === 0 && input >= cr) return input - cr;
  return input;
}

const zero = () => ({ n: 0, in: 0, out: 0, cr: 0, cw: 0, cw1h: 0, usd: 0 });
const tokOf = (s) => s.in + s.out + s.cr + s.cw;
function addTo(s, r) {
  s.n += r.n || 0;
  s.in += r.in || 0;
  s.out += r.out || 0;
  s.cr += r.cr || 0;
  s.cw += r.cw || 0;
  s.cw1h += r.cw1h || 0;
  s.usd += r.usd || 0;
}
function side() {
  return { models: new Map(), days: new Map(), win: new Map(), before: zero() };
}
function bump(map, k, r) {
  let s = map.get(k);
  if (!s) map.set(k, (s = zero()));
  addTo(s, r);
}

// 读 CC Switch 的库。返回 { apps: Map(app → side), window: {from, to, days} | null } 或 null（读不了）
export function readCCSwitch(file, { year, zone }) {
  const clock = makeClock(zone);
  const dayOf = (sec) => clock.parts(sec * 1000).key;
  return withDB(file, (db) => {
    if (!db.has('proxy_request_logs') && !db.has('usage_daily_rollups')) return null;
    const apps = new Map();
    const get = (a) => {
      let s = apps.get(a);
      if (!s) apps.set(a, (s = side()));
      return s;
    };
    const logs = [];
    let minT = Infinity;
    let maxT = -Infinity;
    if (db.has('proxy_request_logs')) {
      db.each('select app_type, model, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, total_cost_usd, created_at, input_token_semantics from proxy_request_logs', [], (r) => {
        const app = String(r.app_type || '');
        const t = Number(r.created_at) || 0;
        if (!t) return;
        const cr = Number(r.cache_read_tokens) || 0;
        const cw = Number(r.cache_creation_tokens) || 0;
        const row = { n: 1, in: freshInput(app, Number(r.input_token_semantics) || 0, Number(r.input_tokens) || 0, cr, cw), out: Number(r.output_tokens) || 0, cr, cw, usd: Number(r.total_cost_usd) || 0 };
        logs.push({ app, model: String(r.model || ''), day: dayOf(t), row });
        if (t < minT) minT = t;
        if (t > maxT) maxT = t;
      });
    }
    // 只有逐条记录、而且整天都在的日子才拿来比读法：第一天可能只剩半天（更早的已经并进按天汇总），最后一天可能还没同步完
    let window = null;
    if (logs.length) {
      const from = dayOf(minT + 86400);
      const to = dayOf(maxT); // 不含这一天
      if (from < to) window = { from, to, days: Math.round((Date.parse(to) - Date.parse(from)) / 86400000) };
    }
    for (const l of logs) {
      if (window && l.day >= window.to) continue; // 最后一天 CC Switch 还没同步完，两边都不算
      const s = get(l.app);
      const k = modelKey(l.model) || '?';
      if (!l.day.startsWith(String(year))) {
        if (l.day < String(year)) addTo(s.before, l.row);
        continue;
      }
      bump(s.models, k, l.row);
      bump(s.days, l.day, l.row);
      if (window && l.day >= window.from && l.day < window.to) bump(s.win, k, l.row);
    }
    if (db.has('usage_daily_rollups')) {
      db.each('select date, app_type, model, request_count, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, total_cost_usd, input_token_semantics from usage_daily_rollups', [], (r) => {
        const app = String(r.app_type || '');
        const day = String(r.date || '');
        const cr = Number(r.cache_read_tokens) || 0;
        const cw = Number(r.cache_creation_tokens) || 0;
        const row = { n: Number(r.request_count) || 0, in: freshInput(app, Number(r.input_token_semantics) || 0, Number(r.input_tokens) || 0, cr, cw), out: Number(r.output_tokens) || 0, cr, cw, usd: Number(r.total_cost_usd) || 0 };
        const s = get(app);
        if (window && day >= window.to) return;
        if (!day.startsWith(String(year))) {
          if (day < String(year)) addTo(s.before, row);
          return;
        }
        bump(s.models, modelKey(r.model) || '?', row);
        bump(s.days, day, row);
      });
    }
    return { apps, window };
  });
}

// 用年轮自己的读取器把这几家逐条读一遍（不走缓存：要按天、按模型的明细）
// until：这一天（含）以后的不算（CC Switch 还没同步到的日子）
export async function readNianlun({ year, zone, io = places(), ids = APPS.map((a) => a[1]), window = null, until = window && window.to, onSource = () => {} }) {
  const clock = makeClock(zone);
  const out = new Map();
  for (const id of ids) {
    const src = sourceById(id);
    if (!src) continue;
    onSource(id);
    const s = side();
    out.set(id, s);
    let files = [];
    try {
      files = (await src.find({ ...io, extra: io.extra || [] })) || [];
    } catch {
      files = [];
    }
    const groups = new Map();
    for (const f of files) {
      const g = f.group || f.path;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(f);
    }
    for (const fs0 of groups.values()) {
      fs0.sort((a, b) => a.btime - b.btime || (a.path < b.path ? -1 : 1));
      const ctx = {
        state: {},
        year,
        bad() {},
        bytes() {},
        emit(e) {
          if (e.k !== 'a' || !e.t) return;
          const p = clock.parts(e.t);
          if (p.y !== year || (until && p.key >= until)) return;
          const k = modelKey(e.model) || '?';
          const row = { n: e.more ? 0 : 1, in: e.in || 0, out: e.out || 0, cr: e.cr || 0, cw: e.cw || 0, cw1h: e.cw1h || 0 };
          bump(s.models, k, row);
          bump(s.days, p.key, row);
          if (window && p.key >= window.from && p.key < window.to) bump(s.win, k, row);
        },
      };
      for (const f of fs0) {
        try {
          await src.parse(f, ctx);
        } catch {}
      }
    }
  }
  return out;
}

const pctDiff = (a, b) => (b ? (a - b) / b : a ? 1 : 0);

// 把两边并起来，算出每一类差距。prices：CC Switch 的价格覆盖（可为 null）
export function compare(cc, nl, { year, prices = null }) {
  const apps = [];
  for (const [ccId, nlId] of APPS) {
    const a = nl.get(nlId) || side();
    const b = (cc.apps && cc.apps.get(ccId)) || side();
    if (!a.models.size && !b.models.size && !tokOf(b.before)) continue;
    const priceUsd = (k, s) => {
      const p = priceOf(k, prices);
      return p ? usdOf(s, p) : null;
    };
    const rows = [];
    const keys = new Set([...a.models.keys(), ...b.models.keys()]);
    const tA = zero();
    const tB = zero();
    let unpriced = [];
    let repriced = 0; // CC Switch 的 token 按今天的价重算
    for (const k of keys) {
      const x = a.models.get(k) || zero();
      const y = b.models.get(k) || zero();
      const usd = priceUsd(k, x);
      x.usd = usd || 0;
      if (usd == null && tokOf(x)) unpriced.push(k);
      const ry = priceUsd(k, y);
      repriced += ry == null ? y.usd : ry;
      addTo(tA, x);
      addTo(tB, y);
      rows.push({ model: k, nl: x, cc: y, diff: pctDiff(tokOf(x), tokOf(y)) });
    }
    rows.sort((p, q) => Math.max(tokOf(q.nl), tokOf(q.cc)) - Math.max(tokOf(p.nl), tokOf(p.cc)));
    // 只比两边都有完整逐条记录的日子
    const win = [];
    const wA = zero();
    const wB = zero();
    for (const k of new Set([...a.win.keys(), ...b.win.keys()])) {
      const x = a.win.get(k) || zero();
      const y = b.win.get(k) || zero();
      x.usd = priceUsd(k, x) || 0;
      addTo(wA, x);
      addTo(wB, y);
      win.push({ model: k, nl: x, cc: y, diff: pctDiff(tokOf(x), tokOf(y)) });
    }
    win.sort((p, q) => Math.max(tokOf(q.nl), tokOf(q.cc)) - Math.max(tokOf(p.nl), tokOf(p.cc)));
    // 逐天比：CC Switch 比年轮多出来的（多半是磁盘上的记录后来被删了，它早先抄下来还留着），
    // 和年轮比它多出来的（多半是它旧版本读漏、读过的文件又不重读）
    const gone = { days: 0, empty: 0, tok: 0 };
    const extra = { days: 0, tok: 0 };
    for (const d of new Set([...a.days.keys(), ...b.days.keys()])) {
      const x = tokOf(a.days.get(d) || zero());
      const y = tokOf(b.days.get(d) || zero());
      if (y - x > Math.max(1000, x * 0.01)) {
        gone.days++;
        gone.tok += y - x;
        if (!x) gone.empty++;
      } else if (x - y > Math.max(1000, y * 0.01)) {
        extra.days++;
        extra.tok += x - y;
      }
    }
    const worst = (s, t) => Math.max(...['in', 'out', 'cr', 'cw'].map((f) => (Math.max(s[f], t[f]) < 1000 ? 0 : Math.abs(pctDiff(s[f], t[f])))));
    apps.push({ id: nlId, ccId, rows, total: { nl: tA, cc: tB, diff: pctDiff(tokOf(tA), tokOf(tB)) }, win, winTotal: { nl: wA, cc: wB, worst: worst(wA, wB) }, gone, extra, repriced, unpriced, before: b.before, cw1h: tA.cw1h });
  }
  return { year, window: cc.window, apps };
}

export { tokOf };
