// 把卡片变成终端里的若干行。每行是一串片段 { t, fg, bg, bold, alt }：
// fg/bg 写的是「角色」（text 正文、sub 次要、mute 淡、ink 这一本的强调色、line 浅线）或直接写色号；
// alt 是不能上色时拿什么字符顶替。
// 图形一律只用实心字符（█ ▀ ▄ ■ 和 ▁…▇ 这类整块、半块、八分块）加颜色深浅，不用 ░▒▓ 这种阴影字——
// 阴影字在真实字体里是点状花纹，一大片看着很乱。不能上色时换成少量几档简单标记（· ▪ ■），保证不乱。
import { heatLevels, heatOf, weekGrid } from '../core/color.js';
import { monthName, num, segments } from '../core/fmt.js';
import { getLang, tr } from '../core/i18n.js';
import { rollText } from '../core/panel.js';
import { otherTitles, REVEAL, revealAt, revealMs } from '../core/reveal.js';
import { accentOf, monthCols } from '../core/share.js';
import { bigRows, canBig } from './bigfont.js';
import { clipWidth, DARK_BG, isLight, mixHex, padEnd, padStart, strWidth, wrapSegs } from './term.js';

const EIGHTH = [' ', '▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
export const MARK = '#4a7fa8';

// 终端底色（不知道就当深色）上的几种派生色：没来的格子、一档档越来越浓的强调色
export function surface(bg) {
  const b = bg || DARK_BG;
  const light = isLight(b);
  return { bg: b, light, empty: mixHex(b, light ? '#000000' : '#ffffff', light ? 0.075 : 0.12) };
}
export function heatShade(level, ink, bg) {
  const s = surface(bg);
  if (!level) return s.empty;
  return mixHex(s.bg, ink, (s.light ? [0, 0.4, 0.6, 0.8, 1] : [0, 0.48, 0.64, 0.82, 1])[level]);
}

// 上色用的一套角色色。text/sub/mute 留空表示用终端自己的前景色（淡的用 dim）；
// 进场淡入时要算出具体颜色，所以另记一个「终端前景色大概是什么」。
export function themeOf(book, _unused, bg) {
  const b = bg || DARK_BG;
  return {
    text: null,
    sub: null,
    mute: null,
    line: '#8a8178',
    // 进度条的底轨：贴着底色，只比底色深（或亮）一点，不抢数据条
    track: mixHex(b, isLight(b) ? '#2e2e2e' : '#d4d4d4', isLight(b) ? 0.1 : 0.13),
    ink: accentOf(book),
    bg: b,
    fgDefault: isLight(b) ? '#2e2e2e' : '#d4d4d4',
  };
}

const row = (segs, extra = {}) => ({ segs: Array.isArray(segs) ? segs : [segs], ...extra });
const blank = () => row([]);

// 「{高亮}普通」→ 片段
function rich(line, base = {}) {
  return segments(line).map((s) => (s.hi ? { t: s.t, fg: 'ink', bold: true } : { t: s.t, ...base }));
}

// ---------- 热力图（一整年一条）：一列一周，周一在上 ----------
// 上色：上下半块拼成方格，一格一天（四行字装下七天），颜色越浓越忙；没来的那天是很淡的一格，按终端底色调。
// 老式控制台：一格一天、七行，用带底色的空格。
// 不能上色：格子分不出深浅，一大片符号只会更乱，干脆不画（这一页只留文字）。
export function heatMap(S, o) {
  const n = S.cal.length;
  if (!o.color) return [];
  const grid = weekGrid(S.year, n);
  const lv = heatLevels(heatOf(S));
  const ink = o.ink || '#a2614a';
  const upto = Math.min(n, o.until || n);
  const showCols = o.cols == null ? grid.cols : o.cols;
  const day = (x, y) => {
    const i = x * 7 + y - grid.wd0;
    if (y > 6 || i < 0 || i >= upto || x >= showCols) return null;
    return i === o.mark ? 'mark' : lv[i];
  };
  const colorOf = (v) => (v == null ? null : v === 'mark' ? MARK : heatShade(v, ink, o.bg));
  const rows = [];
  if (o.labels !== false) {
    // 月份：写在每个月第一天那一列的上方
    let line = '';
    // 挤不下时往右挪一两格（「10月」占四格，紧跟着的「11月」不能因此丢掉）
    monthCols(S.year).forEach((x, m) => {
      const s = monthName(m);
      const at = Math.max(x, strWidth(line) + (line ? 1 : 0));
      if (at - x <= 2 && at + strWidth(s) <= grid.cols + 2) line = padEnd(line, at) + s;
    });
    rows.push(row([{ t: '    ' }, { t: line, fg: 'mute' }]));
  }
  const W = tr('wd.short');
  if (o.color && o.fine) {
    const LAB = [W[0], W[2], W[4], W[6]];
    for (let r = 0; r < 4; r++) {
      const segs = [{ t: padEnd(clipWidth(LAB[r], 3).replace('..', ''), 4), fg: 'mute' }];
      for (let x = 0; x < grid.cols; x++) {
        const a = colorOf(day(x, r * 2));
        const b = colorOf(day(x, r * 2 + 1));
        if (a && b) segs.push({ t: '▀', fg: a, bg: b });
        else if (a) segs.push({ t: '▀', fg: a });
        else if (b) segs.push({ t: '▄', fg: b });
        else segs.push({ t: ' ' });
      }
      rows.push(row(segs, { art: true }));
    }
    return rows;
  }
  for (let y = 0; y < 7; y++) {
    const segs = [{ t: padEnd(y % 2 ? '' : W[y].slice(0, 3), 4), fg: 'mute' }];
    for (let x = 0; x < grid.cols; x++) {
      const v = day(x, y);
      segs.push(v == null ? { t: ' ' } : { t: ' ', bg: colorOf(v) });
    }
    rows.push(row(segs, { art: true }));
  }
  return rows;
}

// 热力图图例：「少 ████ 多」，一档一格
export function heatLegend(o) {
  if (!o.color) return []; // 不上色时没有格子，也就不要图例
  const ink = o.ink || '#a2614a';
  const mid = [1, 2, 3, 4].map((v) => (o.fine ? { t: '█', fg: heatShade(v, ink, o.bg) } : { t: ' ', bg: heatShade(v, ink, o.bg) }));
  return [{ t: tr('less') + ' ', fg: 'mute' }, ...mid, { t: ' ' + tr('more'), fg: 'mute' }];
}

// 「最忙那天」的小方块（不能上色时不画，只留文字）
export function markSeg(o) {
  if (!o.color) return [];
  return [o.fine ? { t: '█', fg: MARK } : { t: ' ', bg: MARK }, { t: ' ' }];
}

// ---------- 竖条 ----------
function vbars(values, { h, bw, gap = 0, fine, colorAt }) {
  const max = Math.max(1e-9, ...values);
  const full = (fine ? '█' : '|').repeat(bw);
  const rows = [];
  for (let r = h - 1; r >= 0; r--) {
    const segs = [];
    values.forEach((v, i) => {
      if (i && gap) segs.push({ t: ' '.repeat(gap) });
      let fill = (v / max) * h;
      if (v > 0 && fill < 0.13) fill = 0.13;
      const part = fill - r;
      const color = colorAt(i);
      if (part >= 1) segs.push({ t: ' '.repeat(bw), bg: color, alt: full });
      else if (part > 0 && fine) {
        const g = EIGHTH[Math.max(1, Math.round(part * 8))].repeat(bw);
        segs.push({ t: g, fg: color, alt: g });
      } else if (part >= 0.4 || (part > 0 && r === 0)) segs.push({ t: ' '.repeat(bw), bg: color, alt: full });
      else segs.push({ t: ' '.repeat(bw) });
    });
    rows.push(row(segs, { art: true }));
  }
  return rows;
}

// 封面的全年波形：一周一根细柱子，越拼越高；下面一行写 1、4、7、10 月从哪一周开始
function waveRows(S, o) {
  const weeks = S.weeks || [];
  if (!weeks.length) return [];
  const ink = o.ink || '#a2614a';
  const max = Math.max(1, ...weeks.map((w) => w.u));
  const tint = (u) => mixHex(surface(o.bg).bg, ink, 0.45 + 0.55 * Math.sqrt(u / max));
  const rows = vbars(weeks.map((w) => w.u), { h: o.compact ? 2 : 3, bw: 1, fine: o.fine, colorAt: (i) => tint(weeks[i].u) });
  let lab = '';
  for (const m of [0, 3, 6, 9]) {
    const x = Math.max(0, weeks.findIndex((w) => +w.to.slice(5, 7) >= m + 1));
    const t = monthName(m);
    if (x >= strWidth(lab) + (lab ? 1 : 0)) lab = padEnd(lab, x) + t;
  }
  rows.push(row([{ t: lab, fg: 'mute' }]));
  return rows;
}

// 几句人话：每句一行，太长就折行
function notesRows(lines, iw) {
  const out = [];
  for (const ln of lines) for (const segs of wrapSegs([{ t: '· ', fg: 'mute' }, ...rich(ln, { fg: 'text' })], iw)) out.push(row(segs));
  return out;
}

// ---------- 横条排行 ----------
function hbars(list, iw, fine) {
  const max = Math.max(1e-9, ...list.map((r) => r.value));
  const vw = Math.max(...list.map((r) => strWidth(r.text)));
  // 名字（如「app.tsx · 个人主页」）写全，条形缩短让位；条形至少留 12 格
  const lw = Math.min(Math.max(...list.map((r) => strWidth(r.label))), Math.max(8, iw - vw - 4 - 12));
  const bw = Math.max(6, iw - lw - vw - 4);
  const out = [];
  for (const r of list) {
    const n = Math.max(1, Math.round((r.value / max) * bw));
    const ink = r.ink || 'ink';
    out.push(
      row(
        [
          { t: padEnd(clipWidth(r.label, lw), lw) + '  ', fg: 'sub' },
          fine ? { t: '▄'.repeat(n), fg: ink, alt: '▄'.repeat(n) } : { t: '='.repeat(n), fg: ink },
          fine ? { t: '▄'.repeat(bw - n), fg: 'track', alt: ' '.repeat(bw - n) } : { t: ' '.repeat(bw - n) },
          { t: '  ' + padStart(r.text, vw), fg: 'mute' },
        ],
        { art: true }
      )
    );
    // 归组的命令：下面一行小字写前几个子命令
    if (r.note) out.push(row([{ t: ' '.repeat(lw + 2) }, { t: clipWidth(r.note, iw - lw - 2), fg: 'mute' }]));
  }
  return out;
}

function factsRows(facts, iw) {
  const kw = Math.max(...facts.map((f) => strWidth(f[0]))) + 3;
  return facts.map(([k, v]) => row([{ t: padEnd(k, kw), fg: 'mute' }, { t: clipWidth(String(v), iw - kw), fg: 'text' }]));
}

function gridRows(items) {
  const kw = Math.max(...items.map((it) => strWidth(it.k))) + 2;
  const vw = Math.max(12, ...items.map((it) => strWidth(it.v) + 3));
  const cell = (it) => [{ t: padEnd(it.k, kw), fg: 'mute' }, { t: padEnd(it.v, vw), fg: 'text', bold: true }];
  const out = [];
  for (let i = 0; i < items.length; i += 2) out.push(row([...cell(items[i]), ...(items[i + 1] ? cell(items[i + 1]) : [])]));
  return out;
}

// ---------- 0.1.6 的几种新图 ----------
const ease3 = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
// 按显示宽度截前 w 格（不加省略号，翻牌动画用）
function headWidth(s, w) {
  let out = '';
  let n = 0;
  for (const ch of String(s)) {
    const cw = strWidth(ch);
    if (n + cw > w) break;
    out += ch;
    n += cw;
  }
  return out;
}

// 口头禅的第二、三名：名次、那句话、几次
function runnersRows(v, iw) {
  const lw = Math.max(...v.rows.map((r) => strWidth(r.label))) + 2;
  return v.rows.map((r) => row([{ t: padEnd(r.label, lw), fg: 'mute' }, { t: clipWidth(r.text, iw - lw - 4 - strWidth(r.v || '×' + r.n)), fg: 'text' }, { t: '  ' + (r.v || '×' + r.n), fg: 'mute' }]));
}

// 那一夜：一条细尺子，你说完最后一句（○）到它收工（●）那一段涂成强调色，下面是钟点
function nightRows(v, o) {
  const W = Math.min(o.iw, 56);
  const X = (h) => Math.max(0, Math.min(W - 1, Math.round(((h - v.from) / Math.max(1, v.to - v.from)) * (W - 1))));
  const a = X(v.lu);
  const b = Math.max(a + 1, X(v.end));
  const lb = tr('nt.it') + ' ' + v.endText;
  const la = tr('nt.you') + ' ' + v.luText;
  const top = [{ t: ' '.repeat(Math.max(0, b + 1 - strWidth(lb))) }, { t: lb, fg: 'ink', bold: true }];
  const segs = [];
  if (a > 0) segs.push({ t: (o.fine ? '─' : '-').repeat(a), fg: 'line' });
  segs.push({ t: o.fine ? '○' : 'o', fg: 'ink', bold: true });
  if (b - a - 1 > 0) segs.push({ t: (o.fine ? '━' : '=').repeat(b - a - 1), fg: 'ink' });
  segs.push({ t: o.fine ? '●' : '*', fg: 'ink', bold: true });
  if (W - b - 1 > 0) segs.push({ t: (o.fine ? '─' : '-').repeat(W - b - 1), fg: 'line' });
  // 钟点：放得下才写（两个数之间至少隔一格）
  let ticks = '';
  for (let h = Math.ceil(v.from); h <= v.to; h++) {
    const x = X(h);
    const lab = String(getLang() === 'en' ? h % 12 || 12 : h % 24);
    if (x < strWidth(ticks) + (ticks ? 1 : 0) || x + strWidth(lab) > W) continue;
    ticks = padEnd(ticks, x) + lab;
  }
  return [row(top), row(segs, { art: true }), row([{ t: ticks, fg: 'mute' }]), row([{ t: ' '.repeat(Math.max(0, Math.min(a, W - strWidth(la)))) }, { t: la, fg: 'sub' }])];
}

// 片尾字幕：右对齐的角色，后面是名字；最后一句彩蛋
function creditsRows(v, iw) {
  const rw = Math.max(...v.rows.map((r) => strWidth(r.role)));
  const out = [];
  for (const r of v.rows) {
    // 按名字折行：一个名字（npm test ×301）不拆开
    const lines = [''];
    for (const n of r.names) {
      const cur = lines[lines.length - 1];
      const next = cur ? cur + ' · ' + n : n;
      if (cur && strWidth(next) > iw - rw - 3) lines.push(n);
      else lines[lines.length - 1] = next;
    }
    lines.forEach((t, i) => out.push(row([{ t: padStart(i ? '' : r.role, rw) + '   ', fg: 'mute' }, { t, fg: 'text' }])));
  }
  if (v.egg) {
    out.push(blank());
    for (const segs of wrapSegs([{ t: v.egg, fg: 'sub' }], iw)) out.push(row(segs));
  }
  return out;
}

// 猜一猜：三个选项；选了以后一个个翻牌（先收窄再展开），答案那张打勾，下面写对没对、一共几次
// o.pick：选了第几个（没选是 null）；o.t：翻牌进度
export function guessRows(card, o) {
  const g = card.guess;
  const rows = [];
  if (card.lead) {
    for (const segs of wrapSegs(rich(card.lead, { fg: 'sub' }), o.iw)) rows.push(row(segs));
    rows.push(blank());
  }
  rows.push(row([{ t: card.line, fg: 'text', bold: true }]));
  rows.push(blank());
  const picked = o.pick != null;
  const t = picked ? (o.t == null ? 1 : o.t) : 0;
  const w = Math.max(...g.options.map((x) => strWidth(x.text))) + 2;
  g.options.forEach((x, i) => {
    const ok = i === g.correct;
    const front = [{ t: ' ' + (i + 1) + '  ', fg: 'ink', bold: true }, { t: padEnd(' ' + x.text, w), fg: 'text' }];
    const back = [
      { t: ' ' + (ok ? (o.fine ? '✓' : 'v') : i === o.pick ? (o.fine ? '✗' : 'x') : ' ') + '  ', fg: ok ? 'ink' : 'mute', bold: true },
      { t: padEnd(' ' + x.text, w), fg: ok ? 'ink' : 'mute', bold: ok },
    ];
    if (!picked) return rows.push(row(front));
    const q = Math.max(0, Math.min(1, (t - i * 0.15) / 0.4)); // 一张接一张
    if (q >= 1) return rows.push(row(back));
    const k = Math.round(w * Math.abs(1 - 2 * q));
    const src = q < 0.5 ? front : back;
    const pad = Math.floor((w - k) / 2);
    rows.push(row([src[0], { t: ' '.repeat(pad) + headWidth(src[1].t, k) + ' '.repeat(w - k - pad), fg: src[1].fg, bold: src[1].bold, inv: true }]));
  });
  rows.push(blank());
  if (!picked) rows.push(row([{ t: tr('gs.keys'), fg: 'mute' }]));
  else if (t < 0.75) rows.push(blank());
  else {
    // 一共几次留给下一页（口头禅）去说，这里只说对没对
    const right = o.pick === g.correct;
    rows.push(row([{ t: right ? tr('gs.right') : tr('gs.wrong', g.text), fg: 'ink', bold: true }, { t: ' · ' + tr('gs.next'), fg: 'sub' }]));
  }
  return rows;
}

// 项目榜换个排法：一排「工地方块」，宽窄按忙了几天，颜色由深到浅；块里写名字和天数
function blockRows(list, iw, o, ink) {
  const rows = list.slice(0, 5);
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  const W = iw - (rows.length - 1);
  // 每块至少放得下自己的名字和天数，余下的按天数分
  const need = rows.map((r) => Math.max(8, strWidth(r.label) + 2, strWidth(r.text) + 2));
  const ws = rows.map((r, i) => Math.max(need[i], Math.round((r.value / total) * W)));
  while (ws.reduce((a, b) => a + b, 0) > W) {
    const room = ws.map((w, i) => w - need[i]);
    const k = room.indexOf(Math.max(...room));
    if (room[k] > 0) ws[k]--;
    else ws[ws.indexOf(Math.max(...ws))]--;
  }
  ws[0] += W - ws.reduce((a, b) => a + b, 0);
  if (!o.color) return [row([{ t: rows.map((r, i) => '[' + padEnd(clipWidth(r.label + ' ' + r.text, ws[i] - 2), ws[i] - 2) + ']').join(' ') }])];
  const s = surface(o.bg);
  const shade = (i) => mixHex(s.bg, ink, 1 - i * 0.16);
  const fgOn = (i) => (isLight(shade(i)) ? '#2f2a25' : '#fbf8f3');
  const line = (f, bold) => row(rows.flatMap((r, i) => [...(i ? [{ t: ' ' }] : []), { t: padEnd(' ' + clipWidth(f(r), ws[i] - 2), ws[i]), bg: shade(i), fg: fgOn(i), bold }]), { art: true });
  return [line((r) => r.label, true), line((r) => r.text, false), line(() => '', false)];
}

// 命令榜换个排法：像在终端里回放——一行一条命令，$ 开头，右边写跑了几次，最后一行光标
function replayRows(cmds, iw0, o) {
  const iw = Math.min(iw0, 44);
  const list = (cmds || []).slice(0, 6);
  const nw = Math.max(...list.map(([, n]) => strWidth('×' + num(n))));
  const out = list.map(([c, n]) => row([{ t: '$ ', fg: 'ink', bold: true }, { t: padEnd(clipWidth(c, iw - nw - 4), iw - nw - 4), fg: 'text', bold: true }, { t: padStart('×' + num(n), nw + 2), fg: 'mute' }]));
  out.push(row([{ t: '$ ', fg: 'ink', bold: true }, { t: o.fine ? '▌' : '_', fg: 'ink' }]));
  return out;
}

// ---------- 称号揭晓：节奏见 src/core/reveal.js（和网页同一套） ----------
export { REVEAL, revealMs, revealAt };

// 你还点亮了这几个：几栏名字，按强弱排（没点亮的一律不写；不写依据）
function moreRows(card, o) {
  const list = otherTitles(card);
  if (!list.length) return [];
  const mark = o.fine ? '● ' : '* ';
  const w = Math.max(...list.map((c) => strWidth(c.name))) + strWidth(mark);
  const per = Math.max(1, Math.min(3, Math.floor((o.iw + 3) / (w + 3))));
  const cw = Math.min(w, Math.floor((o.iw - 3 * (per - 1)) / per));
  const out = [row([{ t: tr('tt.more', list.length), fg: 'sub', bold: true }])];
  for (let i = 0; i < list.length; i += per) {
    const segs = [];
    list.slice(i, i + per).forEach((c, k) => {
      if (k) segs.push({ t: '   ' });
      segs.push({ t: mark, fg: 'ink', bold: true }, { t: padEnd(clipWidth(c.name, cw - strWidth(mark)), cw - strWidth(mark)), fg: 'text' });
    });
    out.push(row(segs));
  }
  return out;
}

// ---------- 大字 ----------
// 年度称号：一枚三行高的强调色印章，字拉开写，和网页、分享图上的大字称号一样有分量。
// 上下两行用整格底色（不用 ▄▀ 半块：有的字体半块和底色之间会漏一条缝）
// typed：打字机效果打出了前几个字（不传就是全部）；印章宽度不变，字一个个出现
function titleBand(card, o, typed = null) {
  const raw = String(card.big);
  const cjk = /[^\x00-\x7f]/.test(raw);
  const spread = (s) => (cjk ? [...s].join(' ') : s.toUpperCase().split('').join(' '));
  let text = spread(raw);
  const tight = strWidth(text) + 8 > o.iw;
  if (tight) text = raw;
  const part = typed == null ? text : tight ? [...raw].slice(0, typed).join('') : spread([...raw].slice(0, typed).join(''));
  if (!o.color) return [row([{ t: '[ ' + padEnd(typed == null ? raw : [...raw].slice(0, typed).join(''), strWidth(raw)) + ' ]', bold: true }])];
  const w = strWidth(text) + 8;
  const edge = () => row([{ t: ' '.repeat(w), bg: 'ink' }], { art: true });
  return [edge(), row([{ t: '    ' + padEnd(part, strWidth(text)) + '    ', fg: '#fbf8f3', bg: 'ink', bold: true }], { art: true }), edge()];
}

function bigLines(card, o) {
  if (card.id === 'title') return titleBand(card, o, o.typed);
  // 先滚动再定格：数字从 0 滚到最终值，位数不够时左边补空格，不跳
  if (card.roll && o.t != null && o.t < 1) card = { ...card, big: rollText(card.big, ease3(o.t / 0.85)).padStart(String(card.big).length, ' ') };
  // 画不成点阵的数字（英文日期「Oct 15」）用卡片给的纯数字写法（10/15）
  if (card.kind === 'num' && !canBig(card.big) && card.digits && canBig(card.digits)) card = { ...card, big: card.digits, unit: card.dunit || card.unit };
  if (card.kind === 'num' && canBig(card.big)) {
    const unit = (i, n) => (i === n - 1 && card.unit ? [{ t: ' ' + card.unit, fg: 'sub', bold: true }] : []);
    if (o.fine) {
      const lines = bigRows(card.big, true);
      return lines.map((ln, i) => row([{ t: ln, fg: 'ink', alt: ln }, ...unit(i, lines.length)], { art: true }));
    }
    if (o.color) {
      // 老式控制台：点阵的每个点用一格带底色的空格
      const lines = bigRows(card.big, false);
      return lines.map((ln, i) => row([...ln.match(/#+| +/g).map((run) => (run[0] === '#' ? { t: ' '.repeat(run.length), bg: 'ink' } : { t: run })), ...unit(i, lines.length)], { art: true }));
    }
  }
  const name = strWidth(card.big) <= 16 ? card.big.replace(/([^\x00-\x7f])(?=[^\x00-\x7f])/g, '$1 ') : card.big;
  return [row([{ t: ' ' + clipWidth(name, o.iw - 4) + ' ', fg: 'ink', bold: true }, ...(card.unit ? [{ t: ' ' + card.unit, fg: 'sub' }] : [])], { band: true })];
}

// ---------- 一张卡 ----------
// o: { iw 内容宽度, fine 能不能用方块字符, color 能不能上色, compact 版面紧张, index, total }
// 返回的第一行固定是小标题，翻页界面会把它换成外框自己的。年轮只在网页里画，终端里不画。
export function renderCard(card, book, report, o) {
  const iw = o.iw;
  const S = book.stats;
  const ink = accentOf(book);
  const rows = [];
  const no = o.total ? `${String(o.index + 1).padStart(2, '0')} / ${String(o.total).padStart(2, '0')}` : '';
  const head = (o.fine ? '── ' : '-- ') + card.kicker;
  rows.push(row([{ t: o.fine ? '── ' : '-- ', fg: 'ink' }, { t: card.kicker, fg: 'sub', bold: true }, { t: ' '.repeat(Math.max(1, iw - strWidth(head) - strWidth(no))) + no, fg: 'mute' }]));
  rows.push(blank());
  // 称号揭晓：先只有「这一年，你是……」，停一下再一个字一个字打出来（节奏见 REVEAL）
  const t0 = o.t == null ? 1 : o.t;
  const nch = [...String(card.big)].length;
  const rv = card.id === 'title' && t0 < 1 ? revealAt(nch, t0 * revealMs(nch)) : null;
  const big = bigLines(card, { ...o, typed: rv ? rv.typed : null });
  if (card.tag) {
    const last = big[big.length - 1];
    last.segs.push({ t: '   ' }, { t: ' ' + card.tag + ' ', fg: 'ink', bold: true, alt: '[' + card.tag + ']' });
  }
  rows.push(...big, blank());
  // 年度称号：「这一年，你是……」停一下，称号一个字一个字打出来，再慢慢浮出判词和证据（数据前面各页都有，不再重复）
  // o.more：揭晓完又按了一下，下面列出「你还点亮了这几个」
  if (card.id === 'title') {
    if (card.lead) rows.splice(2, 0, row(t0 > 0.02 ? [{ t: card.lead, fg: 'sub' }] : []), blank());
    const fq = rv ? rv.quip : 1;
    const fp = rv ? rv.proof : 1;
    rows.push(row(fq > 0 && card.quip ? [{ t: card.quip, fg: 'text', bold: true }] : [], { fade: fq }));
    if (card.line) rows.push(row(fp > 0 ? rich(card.line, { fg: 'sub' }) : [], { fade: fp }));
    if (o.more && !rv) {
      const more = moreRows(card, o);
      if (more.length) rows.push(blank(), ...more);
    }
    return rows;
  }
  if (card.id === 'guess') return [...rows, ...guessRows(card, o)];
  if (card.quip) rows.push(row([{ t: card.quip, fg: 'text', bold: true }]));
  if (card.line) for (const segs of wrapSegs(rich(card.line, { fg: card.quip ? 'sub' : 'text' }), iw)) rows.push(row(segs));
  for (const v of card.viz) {
    if (v.type === 'ring') continue;
    if (v.type === 'heat' && !o.color) continue;
    if (rows[rows.length - 1].segs.length) rows.push(blank());
    if (v.head) rows.push(row([{ t: v.head, fg: 'mute' }]));
    if (v.type === 'bars' && card.id === 'projects') rows.push(...blockRows(v.rows, iw, o, ink));
    else if (v.type === 'bars' && card.id === 'commands' && S.cmds && S.cmds.length) rows.push(...replayRows(S.cmds, iw, o));
    else if (v.type === 'bars') rows.push(...hbars(v.rows, iw, o.fine));
    else if (v.type === 'facts') rows.push(...factsRows(v.rows, iw));
    else if (v.type === 'grid') rows.push(...gridRows(v.items));
    else if (v.type === 'wave') rows.push(...waveRows(S, { ...o, ink }));
    else if (v.type === 'runners') rows.push(...runnersRows(v, iw));
    else if (v.type === 'night') rows.push(...nightRows(v, o));
    else if (v.type === 'trivia') rows.push(...notesRows(v.rows, iw));
    else if (v.type === 'credits') rows.push(...creditsRows(v, iw));
    else if (v.type === 'heat') {
      rows.push(...heatMap(S, { fine: o.fine, color: o.color, bg: o.bg, ink, mark: v.mark, until: report.elapsed }));
      if (o.color) rows.push(row([{ t: '   ' }, ...heatLegend({ ...o, ink }), { t: '   ' }, ...markSeg(o), { t: tr('busiestDay'), fg: 'mute' }], { art: true }));
    }
  }
  // 一句脚注（花费页：怎么估的、哪些认不出价钱）
  if (card.note) {
    rows.push(blank());
    for (const segs of wrapSegs([{ t: card.note, fg: 'mute' }], iw)) rows.push(row(segs));
  }
  return rows;
}

// 一行里的片段拼成带颜色的字符串。theme 把角色换成色号；pen 管怎么输出颜色。
// fade（0–1）：进场时整行由暗到亮——把每段颜色从底色往目标色按比例混，看起来像淡入。
export function paint(r, theme, pen, fade = 1) {
  const T = theme;
  const fading = pen.color && fade < 1;
  const fgDef = T.text || T.fgDefault || '#d4d4d4';
  const ground0 = T.bg || DARK_BG;
  const ground = ground0;
  const role = (c, isBg) => {
    if (c == null) return isBg ? null : fading ? fgDef : null;
    if (c[0] === '#') return c;
    if (c === 'text') return T.text || (fading ? fgDef : null);
    if (c === 'mute') return T.mute || (fading ? mixHex(ground0, fgDef, 0.5) : null);
    if (c === 'sub') return T.sub || (fading ? mixHex(ground0, fgDef, 0.8) : null);
    return T[c] || null;
  };
  const tint = (c) => (fading && c ? mixHex(ground, c, Math.max(0, fade)) : c);
  const base = pen.color ? pen.fg(T.text ? tint(T.text) : null) : '';
  let out = base;
  for (const s of r.segs) {
    if (!pen.color) {
      out += s.alt != null ? s.alt : s.t;
      continue;
    }
    const fg = tint(role(s.fg, false));
    const bg = tint(role(s.bg, true));
    let code = '';
    if (s.bold) code += pen.bold;
    if (s.inv) code += '\x1b[7m';
    if (s.u) code += '\x1b[4m';
    if (s.fg === 'mute' && !T.mute && !fading) code += pen.dim;
    if (fg) code += pen.fg(fg);
    if (bg) code += pen.bg(bg);
    out += code ? code + s.t + pen.reset + base : s.t;
  }
  return out;
}

export function rowWidth(r) {
  let w = r.indent || 0;
  for (const s of r.segs) w += strWidth(s.t);
  return w;
}
