// 分享图和网页共用的几样东西：配色、字体、年轮（只有网页画）、热力方格；还有能直接粘进群聊、推特的文字版。
// 浏览器和 Node 都能跑。默认不带项目名、文件名和用户说过的话；full: true 才带上。

import { heatColor, heatLevels, heatOf, mixHex, weekGrid } from './color.js';
import { clockWord, mdOf, money, num, pct, prettyModel } from './fmt.js';
import { PRODUCT, tr } from './i18n.js';
import { ringGeometry } from './ring.js';
import { monthDays } from './time.js';

export const SHARE_W = 1080;
export const SHARE_H = 1350;
export const PALETTE = { page: '#ecebe6', win: '#f8f7f3', bar: '#efede8', edge: '#dad6cc', text: '#36332e', sub: '#6d675f', mute: '#8f887e', line: '#e3dfd6', empty: '#e8e5de' };
export const FONT_STACK = "'NL Mono','NL Sans','Cascadia Mono',Consolas,Menlo,'Noto Sans SC','PingFang SC','Microsoft YaHei',monospace";

// 分享图和网页用的强调色：聚合版自己的墨色太灰，换一个暖一点的
export function accentOf(book) {
  return book.id === 'all' ? '#a2614a' : book.ink;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unbrace = (s) => String(s || '').replace(/[{}]/g, '');

// ---------- 年轮（SVG 路径） ----------
// 返回一串 <path>。o: { cx, cy, R, paper, cls（给每一圈加 class，网页做动画用）}
export function ringPaths(book, o) {
  const S = book.stats;
  const months = S.months.map((m) => Math.round(m.score));
  const n = 180;
  const geo = ringGeometry(months, S.cal, S.year, n, 12);
  const B = geo.bounds;
  const { cx, cy, R, paper } = o;
  const ink = accentOf(book);
  const max = Math.max(1, ...months);
  const d = (radii) => {
    let s = '';
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2 - Math.PI / 2;
      const r = radii[i] * R;
      s += (i ? 'L' : 'M') + (cx + Math.cos(th) * r).toFixed(1) + ' ' + (cy + Math.sin(th) * r).toFixed(1);
    }
    return s + 'Z';
  };
  const cls = (k) => (o.cls ? ` class="${o.cls}" style="--k:${k}"` : '');
  const layers = book.layers && book.layers.length > 1 ? book.layers : null;
  let out = '';
  for (let m = 11; m >= 0; m--) {
    if (geo.empty[m]) continue;
    if (layers) {
      // 多家：这一圈按各家的分量由里到外分层
      const parts = layers.map((l) => ({ ink: l.ink, v: l.months[m] || 0 })).filter((p) => p.v > 0);
      const total = parts.reduce((a, p) => a + p.v, 0) || 1;
      let acc = total;
      for (let p = parts.length - 1; p >= 0; p--) {
        const f = acc / total;
        const radii = new Float32Array(n);
        for (let i = 0; i < n; i++) radii[i] = B[m][i] + (B[m + 1][i] - B[m][i]) * f;
        out += `<path d="${d(radii)}" fill="${mixHex(paper, parts[p].ink, 0.62)}"${cls(m)}/>`;
        acc -= parts[p].v;
      }
    } else {
      out += `<path d="${d(B[m + 1])}" fill="${mixHex(paper, ink, 0.18 + 0.5 * Math.sqrt(months[m] / max))}"${cls(m)}/>`;
    }
  }
  // 圈线
  const lineInk = layers ? '#4b4640' : ink;
  let lines = '';
  for (let m = 0; m < 12; m++) {
    const last = m === 11;
    lines += `<path d="${d(B[m + 1])}" fill="none" stroke="${lineInk}" stroke-opacity="${geo.empty[m] ? 0.25 : last ? 0.8 : 0.42}" stroke-width="${((last ? R / 90 : R / 240) || 1).toFixed(2)}"${geo.empty[m] ? ` stroke-dasharray="${(R / 50).toFixed(1)} ${(R / 40).toFixed(1)}"` : ''}/>`;
  }
  out += `<g${o.cls ? ` class="${o.cls}-lines"` : ''}>${lines}</g>`;
  out += `<path d="${d(B[0])}" fill="${mixHex(paper, layers ? '#4b4640' : ink, 0.86)}"${cls(-1)}/>`;
  return out;
}

// ---------- 热力图（SVG 方格） ----------
// o: { x, y, w 总宽, ink, paper, empty, mark（标出第几天）, cls }
export function heatRects(stats, o) {
  const n = stats.cal.length;
  const grid = weekGrid(stats.year, n);
  const pitch = o.w / grid.cols;
  const cell = pitch * 0.8;
  const lv = heatLevels(heatOf(stats));
  let out = '';
  for (let i = 0; i < Math.min(n, o.until || n); i++) {
    const { x, y } = grid.at(i);
    const px = (o.x + x * pitch).toFixed(1);
    const py = (o.y + y * pitch).toFixed(1);
    const mark = i === o.mark;
    out += `<rect x="${px}" y="${py}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="${(cell * 0.18).toFixed(1)}" fill="${heatColor(lv[i], o.ink, o.paper, o.empty)}"${mark ? ` stroke="${PALETTE.text}" stroke-width="${(pitch * 0.16).toFixed(1)}"` : ''}${o.cls ? ` class="${o.cls}" style="--k:${x}"` : ''}/>`;
  }
  return { svg: out, height: 7 * pitch, pitch, cols: grid.cols };
}

// 每个月第一天落在第几列（热力图上方写月份用）
export function monthCols(year) {
  const md = monthDays(year);
  const grid = weekGrid(year, md.reduce((a, b) => a + b, 0));
  const out = [];
  let at = 0;
  for (let m = 0; m < 12; m++) {
    out.push(grid.at(at).x);
    at += md[m];
  }
  return out;
}

// ---------- 文字版：短到能直接发推特、朋友圈、群聊（英文按推特的算法不超过 280） ----------
// 写最想晒的几样：发了几条消息（主角）、几个会话、开工几天；主力和占比；token 和折合费用；最晚收工；称号和判词。
// 底部是「来一份你的：npx ai-nianlun」。项目名、文件名、口头禅默认不带（full 才带）。
// monthSquares 是原来那行月度彩色方块，文字版已经不用（没有图例看不懂），留给想自己拼的人。
const SQ = ['⬜', '🟨', '🟧', '🟥'];
export function monthSquares(S, elapsed = 366) {
  const max = Math.max(1, ...S.months.map((m) => m.score));
  const md = monthDays(S.year);
  let at = 0;
  return S.months
    .map((m, i) => {
      const future = at >= elapsed;
      at += md[i];
      if (future || m.score <= 0) return SQ[0];
      const r = m.score / max;
      return r > 2 / 3 ? SQ[3] : r > 1 / 3 ? SQ[2] : SQ[1];
    })
    .join('');
}

export function shareText(report, book, o = {}) {
  const S = book.stats;
  const T = S.totals;
  const n = book.id === 'all' ? book.mix.list.length : 1;
  const out = [tr('sh.title', report.year)];
  out.push(T.u ? tr('sh.line1', num(T.u), num(T.sessions), S.activeDays) : tr('u.days', S.activeDays) + ' · ' + tr('u.sessions', num(T.sessions)));
  // 主力：多家时写用得最多的那家和占比，再带上主力模型；只有一家时写主力模型和占比
  const model0 = S.models.find((m) => m.a > 0);
  const top = book.id === 'all' && book.mix.list.length >= 2 ? book.mix.list[0] : null;
  // 工具名和卡片、分享图同一个叫法（brands.js 里的 name）
  if (top) out.push(tr('sh.main', top.name, pct(top.share), model0 ? prettyModel(model0.name) : ''));
  else if (model0) out.push(tr('sh.main', prettyModel(model0.name), pct(model0.share), ''));
  const money1 = [T.tokens ? tr('sh.tokens', num(T.tokens)) : '', S.cost && S.cost.priced && S.cost.cny >= 1 ? tr('sh.cost', money(S.cost.cny)) : ''].filter(Boolean);
  if (money1.length) out.push(money1.join(tr('sh.join')));
  const late = S.late && S.late.key ? tr('sh.late', clockWord(S.late.h, S.late.min), mdOf(S.late.key)) : '';
  const l2 = tr('sh.line2', late, S.streak.len >= 2 ? S.streak.len : 0);
  if (l2) out.push(l2);
  if (book.title) out.push(tr('sh.line3', book.title.name, book.title.quip || ''));
  if (o.full) {
    const extra = [];
    const proj = book.cards.find((c) => c.id === 'projects');
    if (proj) extra.push(tr('sh.project') + ' ' + proj.big);
    const file = book.cards.find((c) => c.id === 'file');
    if (file) extra.push(tr('sh.file') + ' ' + file.big);
    const vs = book.cards.find((c) => c.id === 'versus');
    const cp = vs && vs.viz[0] && vs.viz[0].rows && vs.viz[0].rows.find((r) => r[2] === true);
    if (cp) extra.push(tr('sh.catch') + ' ' + unbrace(cp[1]));
    if (extra.length) out.push(extra.join(' · '));
  }
  out.push(tr('sh.getYours', PRODUCT.npx));
  if (PRODUCT.home) out.push(PRODUCT.home);
  // 超过推特的 280：先去掉称号后面的判词（数字一个不丢）
  if (book.title && book.title.quip && tweetLength(out.join('\n')) > 280) {
    const i = out.indexOf(tr('sh.line3', book.title.name, book.title.quip));
    if (i >= 0) out[i] = tr('sh.line3', book.title.name, '');
  }
  return out.join('\n');
}

// 推特怎么数字数：网址一律算 23，中日韩文字和表情算 2，其余算 1
export function tweetLength(s) {
  let n = 0;
  const text = String(s).replace(/https?:\/\/\S+/g, () => {
    n += 23;
    return '';
  });
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === 0xfe0f || cp === 0x200d) continue;
    n += (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || cp >= 0x1f000 || (cp >= 0x2600 && cp <= 0x27bf) || (cp >= 0x2b00 && cp <= 0x2bff) ? 2 : 1;
  }
  return n;
}
