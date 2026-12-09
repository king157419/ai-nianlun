// 终端里的成绩单。它是一个「按进度 t 出画面」的函数：t=1 是最终画面，t<1 是进场动画中间的一帧
// （数字还没滚到头、热力图还没铺满）。
//   简约：一张成绩单。抬头一条线，左边一个大号主角数字（你发了多少条消息），右边年度称号和判词；
//        下面一条整年热力图、两列八个数、你说 vs 它回。74 列宽，24 行高的窗口放得下。
//   （终端不再有「详细」：那几块拆成后面的卡片页，见 viewer.js）
import { weekGrid } from '../core/color.js';
import { accentOf } from '../core/share.js';
import { ratioText } from '../core/fmt.js';
import { PRODUCT, tr } from '../core/i18n.js';
import { asOfText, heroOf, panelData, rollText, saidParts, scoreGrid } from '../core/panel.js';
import { bigRows } from './bigfont.js';
import { heatLegend, heatMap } from './render.js';
import { clipWidth, padEnd, strWidth } from './term.js';

const row = (segs, extra = {}) => ({ segs, ...extra });
const blank = () => row([]);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
export const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
// t 在 [a, b] 之间从 0 走到 1（带缓动）
export const phase = (t, a, b, ease = easeOut) => ease(clamp01((t - a) / (b - a)));

const rollRatio = (r, e) => (e >= 1 ? ratioText(r) : ratioText(Math.max(1, r * e)));
const segW = (segs) => segs.reduce((x, s) => x + strWidth(s.t), 0);

export const W = 74; // 成绩单的宽度
const RIGHT = 38; // 右半边从第几列开始（称号、右列的数）

// 一行左右两头对齐
function lr(left, right, w) {
  return [...left, { t: ' '.repeat(Math.max(1, w - segW(left) - segW(right))) }, ...right];
}
// 左右两块拼成一行：右块从第 at 列开始
function join(left, right, at = RIGHT) {
  if (!right || !right.length) return left;
  return [...left, { t: ' '.repeat(Math.max(2, at - segW(left))) }, ...right];
}
// 「{高亮}普通」→ 片段
function rich(line, base = {}) {
  return String(line)
    .split(/[{}]/)
    .map((t, i) => (i % 2 ? { t, fg: 'ink', bold: true } : { t, ...base }))
    .filter((s) => s.t);
}
function clipSegs(segs, w) {
  const out = [];
  let used = 0;
  for (const s of segs) {
    if (used >= w) break;
    const t = clipWidth(s.t, w - used);
    out.push({ ...s, t });
    used += strWidth(t);
  }
  return out;
}

// ---------- 抬头 + 主角 + 称号 ----------
function headRows(P, o, e) {
  const rows = [];
  rows.push(row(lr([{ t: tr('app') + ' ' + P.year, fg: 'ink', bold: true }], [{ t: P.sub + '  ·  ' + asOfText(P), fg: 'mute' }], W)));
  rows.push(row([{ t: (o.fine ? '─' : '-').repeat(W), fg: 'line' }], { art: true }));
  rows.push(blank());
  const hero = heroOf(P);
  const big = rollText(hero.big, e);
  // 大号数字：能用半格字符就是 3 行点阵；不能用就一行加粗的字
  const lines = o.fine ? bigRows(big, true) : [big];
  const unit = { t: ' ' + hero.unit, fg: 'sub', bold: true };
  const left = lines.map((ln, i) => (o.fine ? [{ t: ln, fg: 'ink', alt: ln }, ...(i === lines.length - 1 ? [unit] : [])] : [{ t: ln, fg: 'ink', bold: true }, unit]));
  // 右边：年度称号（强调色加粗）、判词、证据
  const at = Math.max(RIGHT, Math.max(...left.map(segW)) + 4);
  const room = W + 2 - at;
  const right = [];
  if (P.title) {
    right.push([{ t: tr('k.title'), fg: 'mute' }]);
    right.push([{ t: ' ' + P.title + ' ', fg: o.color ? '#fbf8f3' : null, bg: o.color ? 'ink' : null, bold: true, alt: '[' + P.title + ']' }]);
    if (P.quip) right.push(clipSegs([{ t: P.quip, fg: 'text' }], room));
    // 证据里有数：放不下就整句不写（截成「it wrote ..」看不出是几），称号揭晓那页有完整的一句
    if (P.proof && segW(rich(P.proof, { fg: 'mute' })) <= room) right.push(rich(P.proof, { fg: 'mute' }));
  }
  // 左边：一行小字 + 大数字；右边四行，和左边上下对齐
  const L = [[{ t: hero.kick, fg: 'mute' }], ...left];
  const n = Math.max(L.length, right.length);
  // 带底色的称号胶囊、点阵数字算「图」
  for (let i = 0; i < n; i++) rows.push(row(join(L[i] || [], right[i] || [], at), { art: (i > 0 && o.fine) || (right[i] || []).some((s) => s.bg) }));
  return rows;
}

// ---------- 整年热力图 ----------
function heatRows(report, book, o, t) {
  const S = book.stats;
  const grid = weekGrid(S.year, S.cal.length);
  const ink = accentOf(book);
  const rows = heatMap(S, { fine: o.fine, color: o.color, bg: o.bg, ink, until: report.elapsed, cols: Math.ceil(grid.cols * phase(t, 0.08, 0.72, easeInOut)) });
  // 图例放在月份那一行的最右边
  if (o.color) rows[0] = row(lr(rows[0].segs, heatLegend({ ...o, ink }), W), { art: true });
  return rows;
}

// ---------- 两列八个数 ----------
function gridRows(P, e) {
  const cells = scoreGrid(P);
  const cw = RIGHT;
  // 键名一列按最长的那个留宽（英文「Latest sign-off」15 个字），值至少还剩 18 格
  const kw = Math.min(cw - 20, Math.max(...cells.map((c) => strWidth(c[0]))) + 2);
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    const segs = [];
    cells.slice(i, i + 2).forEach(([k, v, roll, note], j) => {
      const val = clipWidth(roll ? rollText(v, e) : v, cw - kw - 2);
      // 数后面跟一句淡色小注（token 总量「含缓存读」），放得下才写
      const tip = note && strWidth(val) + 1 + strWidth(note) <= cw - kw - 2 ? ' ' + note : '';
      const room = cw - kw - strWidth(val);
      segs.push({ t: padEnd(k, kw), fg: 'mute' }, { t: val, bold: true });
      if (tip) segs.push({ t: j ? tip : padEnd(tip, room), fg: 'mute' });
      else if (!j) segs.push({ t: ' '.repeat(Math.max(0, room)) });
    });
    rows.push(row(segs));
  }
  return rows;
}

// 「你说了 约 X token · 它回了 Y token · 1 : N」
export function saidRow(P, e = 1) {
  const parts = saidParts(P);
  const segs = [];
  parts.forEach((p, i) => {
    if (i) segs.push({ t: '  ·  ', fg: 'mute' });
    segs.push({ t: p.k + ' ', fg: 'mute' });
    segs.push({ t: p.hi ? rollRatio(P.said.ratio, e) : rollText(p.v, e), fg: p.hi || i === 0 ? 'ink' : null, bold: true });
  });
  return row(clipSegs(segs, W));
}

// ---------- 简约 ----------
export function minimalRows(report, book, o = {}) {
  const P = panelData(report, book);
  const t = o.t == null ? 1 : o.t;
  const e = phase(t, 0.2, 0.92);
  const rows = headRows(P, o, e);
  rows.push(blank(), ...heatRows(report, book, o, t), blank(), ...gridRows(P, e));
  // 默认这一屏（nianlun）：「你说 vs 它回」两行让给去网页版的出口，24 行的窗口照样放得下
  if (o.go) {
    rows.push(blank(), ...exitRows(o.go, o));
    return rows;
  }
  const said = saidRow(P, e);
  // 「你说 + 它回」下面一行：token 总量拆成 输入 + 缓存 + 输出，看得出总量为什么大那么多；没有 token 的才写趣味换算
  const tail = P.tokSplit ? P.tokSplit.line : P.fun;
  if (said.segs.length || tail) rows.push(blank());
  if (said.segs.length) rows.push(said);
  if (tail) rows.push(row([{ t: clipWidth(rollText(tail, e), W), fg: 'mute' }]));
  return rows;
}

// ---------- 去网页版的出口：一行醒目的怎么去，一行安心话 ----------
// go：'enter' 翻页界面里（按 Enter 就去）；'cmd' 一次打完时（写出命令）；{ url } 已经打开了
export function exitRows(go, o = {}) {
  const b = PRODUCT.bin;
  const mark = { t: (o.fine ? '▶ ' : '> '), fg: 'ink', bold: true };
  const safe = row([{ t: '  ' + tr('go.safe'), fg: 'mute' }]);
  if (go === 'enter') return [row([mark, { t: tr('go.enter'), fg: 'ink', bold: true }, { t: '   ' + tr('go.or', b), fg: 'mute' }]), safe];
  if (go && go.url) return [row([{ t: o.fine ? '✓ ' : 'v ', fg: 'ink', bold: true }, { t: tr('go.opened', go.url), bold: true }]), safe, row([{ t: '  ' + tr('go.stop'), fg: 'mute' }])];
  return [row([mark, { t: tr('go.cmd', b), fg: 'ink', bold: true }]), safe, row([{ t: '  ' + tr('go.more', b), fg: 'mute' }])];
}

// 终端只有这一张成绩单（简约）。原来「详细」多出来的几块（项目榜、命令榜、活跃高峰、各家占比、砸得最狠的文件）
// 在后面各占一页卡片，按 Enter 一页页翻，小窗口也放得下。网页仍有简约 / 详细两套，分享图也认 --style。
export function styleRows(style, report, book, o) {
  return minimalRows(report, book, o);
}

export { rollText };
