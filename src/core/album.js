// 画册风格（网页默认）：浅纸色、宋体、一页一个大数字。图形都从数据本身长出来：
// 全年织纹（一天一根线）、日历点阵、针织热力、作息波形、年度时间轴、你说一粒它回一片。
// 这里只出数据和 SVG 字符串，浏览器和 Node 都能跑；网页（web/album.js）和画册分享卡共用。

import { heatLevels, heatOf, mixHex } from './color.js';
import { hourText, mdOf, money, monthName, num, pct } from './fmt.js';
import { PRODUCT, tr } from './i18n.js';
import { getYours, halfGrids, panelData } from './panel.js';
import { monthDays } from './time.js';

// 纸、墨、线：全站只用这一套
export const AL = { paper: '#f4f1ea', card: '#f8f6f1', text: '#2f2a25', sub: '#6b635a', mute: '#9a9186', line: '#dcd4c7', dot: '#cfc6b8', empty: '#e4ddd2' };
export const SERIF = "'NL Serif','Noto Serif SC','Source Han Serif SC','Songti SC','STSong','SimSun',serif";

// 每家一个固定的低饱和颜色（画册里所有页面、分享卡都用它）
const TONES = {
  claude: '#b07a62',
  codex: '#5f8a7e',
  antigravity: '#6c84a4',
  gemini: '#8b80a8',
  cursor: '#7a7f86',
  deepseek: '#6380a6',
  openclaw: '#b6705f',
  workbuddy: '#6f957b',
  kimi: '#7b97ad',
  opencode: '#977c5e',
  copilot: '#7f7499',
  kiro: '#9b87ae',
  chatgpt: '#a6915c',
  claudeweb: '#c09b7a',
  pi: '#6e939e',
  ollama: '#a5808b',
  all: '#8e6b56',
};
export function toneOf(id, ink) {
  return TONES[id] || (ink ? mixHex(ink, '#8f897f', 0.35) : '#8a8178');
}

// 同一种颜色由浅到深的几档（单家的模型排行、占比用）
export function shadesOf(tone, n) {
  return Array.from({ length: n }, (_, i) => mixHex(AL.paper, tone, n <= 1 ? 1 : 1 - (i / (n - 1)) * 0.62));
}

const xe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = (v) => (Math.round(v * 10) / 10).toString();
const ani = (cls, k) => (cls ? ` class="${cls}" style="--k:${k}"` : '');
const svgOpen = (w, h, extra = '') => `<svg viewBox="0 0 ${f1(w)} ${f1(h)}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"${extra}>`;

// 一段字在宋体里大约多宽（字号为 1）：汉字 1，拉丁字母和数字 0.56
export function serifWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += ch.codePointAt(0) > 0x2e80 ? 1 : /[A-Z]/.test(ch) ? 0.68 : ch === ' ' ? 0.28 : 0.54;
  return w;
}

const alUntil = (report, S) => Math.min(S.cal.length, report.elapsed || S.cal.length);

// ---------- 每天由哪一家「领衔」：聚合版的织纹按它上色 ----------
export function dayTones(report, book) {
  const S = book.stats;
  const base = toneOf(book.id, book.ink);
  const out = new Array(S.cal.length).fill(base);
  if (book.id !== 'all' || report.books.length < 2) return out;
  for (let i = 0; i < out.length; i++) {
    let best = null;
    let v = 0;
    for (const b of report.books) {
      const x = b.stats.cal[i] || 0;
      if (x > v) {
        v = x;
        best = b;
      }
    }
    if (best) out[i] = toneOf(best.id, best.ink);
  }
  return out;
}

// ---------- 全年织纹：一天一根竖线，越忙越长，颜色是那天的主角 ----------
export function weaveSVG(report, book, o = {}) {
  const W = o.w || 1000;
  const H = o.h || 220;
  const S = book.stats;
  const n = S.cal.length;
  const last = alUntil(report, S);
  const tones = dayTones(report, book);
  const max = Math.max(1, ...S.cal);
  const pitch = W / n;
  const sw = Math.max(0.8, pitch * 0.5);
  const mid = H / 2;
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = f1((o.x || 0) + (i + 0.5) * pitch);
    const y0 = (o.y || 0) + mid;
    if (i >= last) {
      s += `<circle cx="${x}" cy="${f1(y0)}" r="${f1(sw * 0.32)}" fill="${AL.line}"${ani(o.cls, i)}/>`;
      continue;
    }
    const v = S.cal[i];
    if (!v) {
      s += `<circle cx="${x}" cy="${f1(y0)}" r="${f1(sw * 0.42)}" fill="${AL.dot}"${ani(o.cls, i)}/>`;
      continue;
    }
    const r = Math.sqrt(v / max);
    const hh = (mid - sw) * (0.1 + 0.9 * r);
    s += `<line x1="${x}" y1="${f1(y0 - hh)}" x2="${x}" y2="${f1(y0 + hh)}" stroke="${mixHex(AL.paper, tones[i], 0.5 + 0.5 * r)}" stroke-width="${f1(sw)}" stroke-linecap="round"${ani(o.cls, i)}/>`;
  }
  return o.wrap === false ? s : svgOpen(W, H, ' class="weave"') + s + '</svg>';
}

// ---------- 日历点阵：一行一个月，一粒一天；来了是实心，没来是一粒小点 ----------
export function monthRows(report, book) {
  const S = book.stats;
  const md = monthDays(S.year);
  const last = alUntil(report, S);
  const tone = toneOf(book.id, book.ink);
  const lv = heatLevels(heatOf(S));
  const rows = [];
  let at = 0;
  for (let m = 0; m < 12; m++) {
    let s = '';
    for (let d = 0; d < md[m]; d++) {
      const i = at + d;
      const cx = f1(d * 10 + 5);
      if (i >= last) s += `<circle cx="${cx}" cy="5" r="1.1" fill="${AL.line}"${ani('f', m * 3 + d)}/>`;
      else if (S.cal[i]) s += `<circle cx="${cx}" cy="5" r="3.5" fill="${mixHex(AL.paper, tone, [0, 0.55, 0.7, 0.85, 1][lv[i]])}"${ani('f', m * 3 + d)}/>`;
      else s += `<circle cx="${cx}" cy="5" r="1.3" fill="${AL.dot}"${ani('f', m * 3 + d)}/>`;
    }
    rows.push({ m, svg: svgOpen(310, 10) + s + '</svg>', days: S.cal.slice(at, at + md[m]).filter((x) => x > 0).length });
    at += md[m];
  }
  return rows;
}

// ---------- 针织热力：一年切上下两半，一针一天，越忙针脚越大越浓；最忙那天绕一圈细线 ----------
export function knitHalves(report, book, mark = -1) {
  const S = book.stats;
  const last = alUntil(report, S);
  const tone = toneOf(book.id, book.ink);
  const lv = heatLevels(heatOf(S));
  const P = 20;
  const cols = Math.max(...halfGrids(S.year).map((g) => g.cols));
  return halfGrids(S.year).map((g) => {
    let s = '';
    let marked = null;
    for (let i = g.from; i < g.to; i++) {
      const { x, y } = g.at(i);
      const cx = f1(x * P + P / 2);
      const cy = f1(y * P + P / 2);
      if (i >= last) s += `<circle cx="${cx}" cy="${cy}" r="1.2" fill="${AL.line}"${ani('f', x)}/>`;
      else if (!lv[i]) s += `<circle cx="${cx}" cy="${cy}" r="1.7" fill="${AL.dot}"${ani('f', x)}/>`;
      else s += `<circle cx="${cx}" cy="${cy}" r="${[0, 4.4, 5.8, 7.1, 8.3][lv[i]]}" fill="${mixHex(AL.paper, tone, [0, 0.42, 0.62, 0.82, 1][lv[i]])}"${ani('f', x)}/>`;
      if (i === mark) marked = { cx, cy, x };
    }
    if (marked) s += `<circle cx="${marked.cx}" cy="${marked.cy}" r="9.6" fill="none" stroke="${AL.text}" stroke-width="1.2"${ani('f', marked.x + 2)}/>`;
    return { svg: svgOpen(cols * P, 7 * P) + s + '</svg>', months: g.months.map((mm) => ({ m: mm.m, at: (mm.x * P) / (cols * P) })), cols };
  });
}

// ---------- 年度时间轴：一天一道刻度，最长连续那一段用一根粗线标出来 ----------
export function timelineSVG(report, book) {
  const S = book.stats;
  const n = S.cal.length;
  const last = alUntil(report, S);
  const tone = toneOf(book.id, book.ink);
  const max = Math.max(1, ...S.cal);
  const W = 1000;
  const H = 150;
  const base = 126;
  const pitch = W / n;
  let s = `<line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="${AL.line}" stroke-width="1"/>`;
  for (let i = 0; i < last; i++) {
    if (!S.cal[i]) continue;
    const r = Math.sqrt(S.cal[i] / max);
    const x = f1((i + 0.5) * pitch);
    s += `<line x1="${x}" y1="${base}" x2="${x}" y2="${f1(base - 10 - 62 * r)}" stroke="${mixHex(AL.paper, tone, 0.45 + 0.4 * r)}" stroke-width="${f1(pitch * 0.55)}" stroke-linecap="round"${ani('f', i)}/>`;
  }
  const k = (key) => {
    const y = +key.slice(0, 4);
    return Math.round((Date.UTC(y, +key.slice(5, 7) - 1, +key.slice(8, 10)) - Date.UTC(y, 0, 1)) / 86400000);
  };
  let span = null;
  if (S.streak && S.streak.len >= 2 && S.streak.from) {
    const a = k(S.streak.from) * pitch;
    const b = (k(S.streak.to) + 1) * pitch;
    s += `<rect x="${f1(a)}" y="14" width="${f1(Math.max(4, b - a))}" height="7" rx="3.5" fill="${tone}" class="f grow" style="--k:${Math.round(k(S.streak.from))}"/>`;
    s += `<line x1="${f1(a)}" y1="26" x2="${f1(a)}" y2="${base}" stroke="${tone}" stroke-width="1" stroke-dasharray="2 3" opacity=".6"/>`;
    s += `<line x1="${f1(b)}" y1="26" x2="${f1(b)}" y2="${base}" stroke="${tone}" stroke-width="1" stroke-dasharray="2 3" opacity=".6"/>`;
    span = { from: a / W, to: b / W, text: mdOf(S.streak.from) + ' — ' + mdOf(S.streak.to) };
  }
  const md = monthDays(S.year);
  const months = [];
  let at = 0;
  for (let m = 0; m < 12; m++) {
    months.push(at / n);
    s += `<line x1="${f1(at * pitch)}" y1="${base}" x2="${f1(at * pitch)}" y2="${base + 6}" stroke="${AL.mute}" stroke-width="1"/>`;
    at += md[m];
  }
  return { svg: svgOpen(W, H) + s + '</svg>', span, months };
}

// ---------- 最拼的一周：一周一根柱子，最拼的那一周用整色；最拼的那个月在背后铺一块浅色底 ----------
// v 是卡片里的 { rows: [{ u, from, to, no }], mark 最拼那一周的下标, month 最拼的月（从 1 数） }
export function weeksSVG(report, book, v) {
  const tone = toneOf(book.id, book.ink);
  const rows = v.rows;
  const n = rows.length;
  const W = 1000;
  const H = 170;
  const base = 152;
  const top = 26;
  const pitch = W / n;
  const bw = Math.max(3, pitch * 0.56);
  const max = Math.max(1, ...rows.map((w) => w.u));
  const until = report.elapsed || 366;
  const inMonth = (w, m) => +w.from.slice(5, 7) <= m && +w.to.slice(5, 7) >= m;
  const a = rows.findIndex((w) => inMonth(w, v.month));
  let b = a;
  while (b + 1 < n && inMonth(rows[b + 1], v.month)) b++;
  let s = '';
  if (a >= 0) s += `<rect x="${f1(a * pitch)}" y="${top - 12}" width="${f1((b - a + 1) * pitch)}" height="${base - top + 12}" rx="8" fill="${mixHex(AL.paper, tone, 0.13)}" class="f" style="--k:0"/>`;
  s += `<line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="${AL.line}" stroke-width="1"/>`;
  rows.forEach((w, i) => {
    const x = f1((i + 0.5) * pitch);
    const day0 = Math.round((Date.UTC(+w.from.slice(0, 4), +w.from.slice(5, 7) - 1, +w.from.slice(8, 10)) - Date.UTC(+w.from.slice(0, 4), 0, 1)) / 86400000);
    if (day0 >= until) s += `<circle cx="${x}" cy="${base - 6}" r="${f1(bw * 0.18)}" fill="${AL.line}"${ani('f', i)}/>`;
    else if (!w.u) s += `<circle cx="${x}" cy="${base - 6}" r="${f1(bw * 0.24)}" fill="${AL.dot}"${ani('f', i)}/>`;
    else {
      const r = w.u / max;
      const y = base - 6 - (base - top - 6) * r;
      const fill = i === v.mark ? tone : mixHex(AL.paper, tone, 0.32 + 0.28 * r);
      s += `<line x1="${x}" y1="${base - 6}" x2="${x}" y2="${f1(Math.min(base - 6.01, y))}" stroke="${fill}" stroke-width="${f1(bw)}" stroke-linecap="round"${ani('f', i)}/>`;
    }
  });
  // 月份刻度：每个月 1 号落在哪一周
  const months = [];
  for (let m = 0; m < 12; m++) {
    const k = rows.findIndex((w) => +w.to.slice(5, 7) >= m + 1);
    if (k >= 0) months.push({ m, at: k / n, peak: m + 1 === v.month });
  }
  return { svg: svgOpen(W, H) + s + '</svg>', peakAt: (v.mark + 0.5) / n, peakTop: 1 - (base - 6 - (base - top - 6)) / H, months };
}

// ---------- 最长一次对话：一条 24 小时的尺子，从开始到收工那一段加粗涂色 ----------
// v 是卡片里的 { from, to, fromText, toText }（小时，过了午夜就大于 24）
export function sessionSpan(v, tone) {
  const end = Math.max(24, Math.ceil(v.to));
  const W = 1000;
  const H = 34;
  const x = (h) => (h / end) * W;
  let s = `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="${AL.line}" stroke-width="1.5"/>`;
  for (let hh = 0; hh <= end; hh += 3) s += `<line x1="${f1(x(hh))}" y1="${H / 2 - (hh % 6 ? 3 : 6)}" x2="${f1(x(hh))}" y2="${H / 2 + (hh % 6 ? 3 : 6)}" stroke="${AL.mute}" stroke-width="1"/>`;
  s += `<rect x="${f1(x(v.from))}" y="${H / 2 - 6}" width="${f1(Math.max(6, x(v.to) - x(v.from)))}" height="12" rx="6" fill="${tone}" class="f grow" style="--k:40"/>`;
  s += `<circle cx="${f1(x(v.from))}" cy="${H / 2}" r="7" fill="${AL.paper}" stroke="${AL.text}" stroke-width="1.5" class="late"/>`;
  s += `<circle cx="${f1(x(v.to))}" cy="${H / 2}" r="7" fill="${AL.text}" class="late"/>`;
  const ticks = [];
  for (let hh = 0; hh <= end; hh += 6) ticks.push([String(hh % 24), hh / end]);
  return { svg: svgOpen(W, H) + s + '</svg>', from: v.from / end, to: v.to / end, ticks };
}

// ---------- 作息波形：24 小时连成一条柔和的曲线，最常出没的那个钟点落一粒点 ----------
export function waveSVG(book) {
  const hrs = book.stats.hours;
  const tone = toneOf(book.id, book.ink);
  const W = 1000;
  const H = 300;
  const base = 280;
  const top = 34;
  const max = Math.max(1, ...hrs);
  const pts = hrs.map((v, i) => [(i / 23) * W, base - (v / max) * (base - top)]);
  // Catmull-Rom 转三次贝塞尔：曲线穿过每个点，又不打折
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(base, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(base, p2[1] - (p3[1] - p1[1]) / 6)];
    d += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  const peak = book.stats.peakHour;
  const [px, py] = pts[peak];
  let s = `<defs><linearGradient id="wv-${book.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tone}" stop-opacity=".30"/><stop offset="1" stop-color="${tone}" stop-opacity=".04"/></linearGradient></defs>`;
  s += `<line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="${AL.line}" stroke-width="1"/>`;
  s += `<path d="${d}L${W} ${base}L0 ${base}Z" fill="url(#wv-${book.id})" class="area"/>`;
  s += `<path d="${d}" fill="none" stroke="${tone}" stroke-width="2.4" stroke-linecap="round" pathLength="1" class="draw"/>`;
  s += `<line x1="${f1(px)}" y1="${f1(py + 10)}" x2="${f1(px)}" y2="${base}" stroke="${AL.text}" stroke-width="1" stroke-dasharray="2 4" class="late"/>`;
  s += `<circle cx="${f1(px)}" cy="${f1(py)}" r="7" fill="${AL.paper}" stroke="${AL.text}" stroke-width="1.6" class="late"/>`;
  return { svg: svgOpen(W, H) + s + '</svg>', peak: px / W };
}

// ---------- 你说一粒，它回一片：比例 ≤ 800 时一粒就是 1 个 token，再多就按比例缩 ----------
export function versusField(ratio, tone) {
  const exact = ratio <= 800;
  const n = exact ? Math.max(1, Math.round(ratio)) : 500;
  const per = exact ? 1 : Math.round(ratio / 500);
  const cols = Math.max(8, Math.ceil(Math.sqrt(n * 2.2)));
  const rows = Math.ceil(n / cols);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = i % cols;
    const y = Math.floor(i / cols);
    s += `<circle cx="${x * 10 + 5}" cy="${y * 10 + 5}" r="3" fill="${mixHex(AL.paper, tone, 0.55 + 0.35 * ((x * 7 + y * 13) % 5) / 4)}"${ani('f', i)}/>`;
  }
  return { svg: svgOpen(cols * 10, rows * 10) + s + '</svg>', n, per, cols, rows };
}

// ---------- 色带：各家（或各模型）的占比连成一条带子 ----------
export function bandParts(rows, tone) {
  const total = rows.reduce((x, r) => x + r.value, 0) || 1;
  const shades = shadesOf(tone, rows.length);
  return rows.map((r, i) => ({ label: r.label, text: r.text, share: r.value / total, tone: r.tone || shades[i] }));
}

// ---------- 画册分享卡：竖版 1080×1350，自包含 SVG ----------
function alFit(s, size, room) {
  return Math.max(16, Math.min(size, Math.floor(room / Math.max(0.1, serifWidth(s)))));
}
const alText = (x, y, s, size, fill, extra = '') => `<text x="${f1(x)}" y="${f1(y)}" font-size="${size}" fill="${fill}"${extra}>${xe(s)}</text>`;

export function albumSVG(report, book, o = {}) {
  const P = panelData(report, book);
  const S = book.stats;
  const tone = toneOf(book.id, book.ink);
  const L = 96;
  const R = 984;
  let g = `<rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${AL.line}" stroke-width="1.5"/>`;
  // 抬头：产品名 · 年份，右边是谁
  g += alText(L, 136, tr('app') + ' · ' + P.year, 26, AL.mute, ' letter-spacing="3"');
  g += alText(R, 136, P.sub, alFit(P.sub, 26, 420), AL.mute, ' text-anchor="end"');
  g += `<line x1="${L}" y1="168" x2="${R}" y2="168" stroke="${AL.line}" stroke-width="1.5"/>`;
  // 主角：年度称号（没有称号就写开工天数）
  const persona = P.title || tr('u.days', P.activeDays);
  const titleCard = book.cards.find((c) => c.id === 'title');
  g += alText(L, 262, tr('al.c.persona'), 30, AL.sub);
  const big = alFit(persona, 168, R - L);
  g += alText(L - 4, 262 + big * 1.02, persona, big, AL.text, ' font-weight="600"');
  let lineY = 262 + big * 1.02 + 70;
  // 判词一行（深色），下面一行小字证据
  if (P.quip) {
    g += alText(L, lineY, P.quip, alFit(P.quip, 40, R - L), AL.text);
    lineY += 54;
  }
  const proof = titleCard && titleCard.line ? titleCard.line.replace(/[{}]/g, '') : '';
  if (proof) {
    g += alText(L, lineY, proof, alFit(proof, P.quip ? 28 : 34, R - L), AL.sub);
    lineY += 48;
  }
  // 主力工具（和卡片、文字版同一个叫法）
  if (P.main) {
    const ml = tr('sh.mainImg', P.main.name, pct(P.main.share), P.main.model);
    g += alText(L, lineY, ml, alFit(ml, 28, R - L), AL.sub);
    lineY += 48;
  }
  // 一整年的织纹：上面字多的时候矮一点，下面六个数的位置不变
  const wy = Math.max(lineY + 12, 560);
  const wh = Math.max(120, Math.min(190, 190 - (wy - 617)));
  g += weaveSVG(report, book, { x: L, y: wy, w: R - L, h: wh, wrap: false });
  g += alText(L, wy + wh + 42, monthName(0), 22, AL.mute);
  g += alText(R, wy + wh + 42, monthName(11), 22, AL.mute, ' text-anchor="end"');
  // 六个数，三列两行：消息（强调色）、会话、开工天数；来回的 token、折合费用、最晚收工
  const cells = [
    [num(P.u || P.a), tr('al.c.msgs')],
    [num(P.sessions), tr('al.c.sessions')],
    [String(P.activeDays), tr('al.c.days')],
    ...(P.tokens ? [[num(P.tokens), tr('al.c.tokens'), tr('al.c.tokensNote')]] : []),
    ...(P.cost ? [[money(P.cost), tr('al.c.cost')]] : []),
    P.late ? [P.late, tr('pn.late')] : [hourText(P.peak), tr('al.c.peak')],
    [String(P.streakMax), tr('al.c.streak')],
  ].slice(0, 6);
  const gy = wy + wh + 100;
  const per = 3;
  const cw = (R - L) / per;
  cells.forEach(([v, k, note], i) => {
    const x = L + (i % per) * cw;
    const y = gy + Math.floor(i / per) * 150;
    if (note) g += alText(x, y + 148, note, alFit(note, 19, cw - 46), AL.mute);
    g += `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x + cw - 36)}" y2="${f1(y)}" stroke="${AL.line}" stroke-width="1.5"/>`;
    g += alText(x, y + 82, v, alFit(v, 72, cw - 50), i ? AL.text : tone, ' font-weight="300"');
    g += alText(x, y + 122, k, alFit(k, 24, cw - 46), AL.mute);
  });
  // 底部：来一份你的
  g += `<line x1="${L}" y1="1218" x2="${R}" y2="1218" stroke="${AL.line}" stroke-width="1.5"/>`;
  g += alText(L, 1266, getYours(), 30, AL.text, ' font-weight="500"');
  if (PRODUCT.home) g += alText(R, 1266, PRODUCT.home.replace(/^https?:\/\//, ''), 22, AL.mute, ' text-anchor="end"');
  const style = (o.fontCSS || '') + `text{font-family:${SERIF}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><style>${style}</style><rect width="1080" height="1350" fill="${AL.paper}"/>${g}</svg>`;
}
