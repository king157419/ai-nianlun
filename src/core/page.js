// 每一页都能单独存成一张图（1080×1350，手机上正好一屏），终端按 P、网页点「存这一页」共用这一份。
// 和分享图同一条规矩：默认不带项目名、文件名和你说过的话（口头禅那一个词除外）；full: true 才带上。
// 另有「自己换称号」：withTitle 把一本里用到称号的地方（称号页、成绩单、分享图、文字版）换成你选的那一个。
// 浏览器和 Node 都能跑。网页导出时几个文件会拼在一起，所以这里顶层的名字都带 sp 前缀，不和别的文件撞。

import { num as numText, segments } from './fmt.js';
import { PRODUCT, tr } from './i18n.js';
import { heatRects } from './share.js';
import { AL, SERIF, serifWidth, toneOf, weeksSVG } from './album.js';

// ---------- 自己换称号 ----------
// idOrName：称号的 id（nail、git…）或名字（中英文都认，不分大小写）。只能换成点亮了的（称号页 choices 里有的）。
// 换不了返回 null；换成功返回一本新的（原来那本不动）。
export function titleChoices(book) {
  const card = (book.cards || []).find((c) => c.id === 'title');
  return card && card.choices ? card.choices : [];
}
export function findTitle(book, idOrName) {
  const k = String(idOrName || '').trim().toLowerCase();
  if (!k) return null;
  return titleChoices(book).find((c) => c.id.toLowerCase() === k || c.name.toLowerCase() === k) || null;
}
export function withTitle(book, idOrName) {
  const ch = findTitle(book, idOrName);
  if (!ch) return null;
  if (book.title && book.title.id === ch.id) return book;
  const title = { ...(book.title || {}), id: ch.id, name: ch.name, quip: ch.quip, proof: ch.proof || '', s: book.title ? book.title.s : 1, picked: true };
  const cards = book.cards.map((c) => (c.id === 'title' ? { ...c, big: ch.name, tid: ch.id, quip: ch.quip, line: ch.proof || '' } : c));
  const summary = book.summary && book.summary.rows ? { ...book.summary, rows: book.summary.rows.map((r) => (r.id === 'title' ? { ...r, v: ch.name } : r)) } : book.summary;
  return { ...book, title, cards, summary };
}

// ---------- 存这一页 ----------
const spEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const spR = (v) => (Math.round(v * 10) / 10).toString();
const spFit = (s, size, room) => Math.max(14, Math.min(size, Math.floor(room / Math.max(0.1, serifWidth(s)))));
const spText = (x, y, s, size, fill, extra = '') => `<text x="${spR(x)}" y="${spR(y)}" font-size="${size}" fill="${fill}"${extra}>${spEsc(s)}</text>`;
// 「{高亮}普通」→ 带强调色的一行字
function spRich(x, y, line, size, fill, hi, extra = '') {
  const segs = segments(String(line || ''));
  return `<text x="${spR(x)}" y="${spR(y)}" font-size="${size}" fill="${fill}"${extra}>${segs.map((s) => (s.hi ? `<tspan fill="${hi}" font-weight="600">${spEsc(s.t)}</tspan>` : spEsc(s.t))).join('')}</text>`;
}
const spPlain = (s) => String(s || '').replace(/[{}]/g, '');

// 一页存图时去掉哪些东西。返回新的卡片（原来的不动）。
// 项目名、文件名：大字换成「6 个项目」「一个文件」，排行里的名字换成「项目 1」「文件 1」；
// 写着用户自己内容的一行（facts 第三项为 true）、口头禅第二三名、花絮里你的原话、片尾的拍摄地点：不出图。
export function privateSafe(card, book, full = false) {
  if (full) return card;
  const c = { ...card, viz: [] };
  if (card.priv) {
    if (card.id === 'projects') c.big = tr('sv.projBig', ((book.stats && book.stats.projects) || []).length || 1);
    else if (card.id === 'file') c.big = tr('sv.fileBig');
    else c.big = tr('sv.hidden');
  }
  for (const v of card.viz || []) {
    if (v.type === 'facts') {
      const rows = v.rows.filter((r) => r[2] !== true);
      if (rows.length) c.viz.push({ ...v, rows });
    } else if (v.type === 'bars' && v.priv) c.viz.push({ ...v, rows: v.rows.map((r, i) => ({ ...r, label: tr(card.id === 'file' ? 'sv.file' : 'sv.proj', i + 1), note: '' })) });
    else if (v.type === 'runners' && v.priv) continue;
    else if (v.type === 'trivia' && v.priv && v.priv.length) {
      // 花絮里写着你原话的那几行（「你只回了一句……」）不出图
      const rows = v.rows.filter((r, i) => !v.priv.includes(i));
      if (rows.length) c.viz.push({ ...v, rows, priv: [] });
    }
    else if (v.type === 'credits') c.viz.push({ ...v, rows: v.rows.filter((r) => !r.priv) });
    else c.viz.push(v);
  }
  return c;
}

const SP_L = 96;
const SP_R = 984;

// 图形部分：从 y 开始画，返回 { svg, h }
function spViz(v, ctx) {
  const { y, tone, S, report, book } = ctx;
  const W = SP_R - SP_L;
  let g = '';
  if (v.type === 'facts') {
    const rows = v.rows.slice(0, 7);
    rows.forEach(([k, val], i) => {
      const yy = y + i * 66;
      g += `<line x1="${SP_L}" y1="${spR(yy)}" x2="${SP_R}" y2="${spR(yy)}" stroke="${AL.line}" stroke-width="1.2"/>`;
      g += spText(SP_L, yy + 44, k, 26, AL.mute);
      const vv = spPlain(val);
      g += spText(SP_R, yy + 44, vv, spFit(vv, 28, W - 260), AL.text, ' text-anchor="end"');
    });
    return { svg: g, h: rows.length * 66 + 10 };
  }
  if (v.type === 'grid') {
    v.items.forEach((it, i) => {
      const x = SP_L + (i % 2) * (W / 2);
      const yy = y + Math.floor(i / 2) * 96;
      g += spText(x, yy + 30, it.k, 24, AL.mute);
      g += spText(x, yy + 76, it.v, spFit(it.v, 40, W / 2 - 30), AL.text, ' font-weight="500"');
    });
    return { svg: g, h: Math.ceil(v.items.length / 2) * 96 + 10 };
  }
  if (v.type === 'bars') {
    const rows = v.rows.slice(0, 5);
    const max = Math.max(1e-9, ...rows.map((r) => r.value));
    rows.forEach((r, i) => {
      const yy = y + i * 78;
      g += spText(SP_L, yy + 28, r.label, spFit(r.label, 28, W - 200), AL.text);
      g += spText(SP_R, yy + 28, r.text, 26, AL.sub, ' text-anchor="end"');
      g += `<rect x="${SP_L}" y="${spR(yy + 42)}" width="${W}" height="10" rx="5" fill="${AL.empty}"/>`;
      g += `<rect x="${SP_L}" y="${spR(yy + 42)}" width="${spR(Math.max(10, (r.value / max) * W))}" height="10" rx="5" fill="${i ? ctx.soft : tone}"/>`;
    });
    return { svg: g, h: rows.length * 78 + 10 };
  }
  if (v.type === 'stack') {
    let x = SP_L;
    v.parts.forEach((p) => {
      const w = p.share * W;
      g += `<rect x="${spR(x)}" y="${y}" width="${spR(Math.max(0, w - 3))}" height="22" rx="4" fill="${p.ink}"/>`;
      x += w;
    });
    let lx = SP_L;
    let ly = y + 70;
    v.parts.forEach((p) => {
      const s = p.label + ' ' + Math.round(p.share * 100) + '%';
      const w = serifWidth(s) * 24 + 52;
      if (lx + w > SP_R) {
        lx = SP_L;
        ly += 40;
      }
      g += `<rect x="${spR(lx)}" y="${spR(ly - 17)}" width="16" height="16" rx="3" fill="${p.ink}"/>`;
      g += spText(lx + 26, ly, s, 24, AL.sub);
      lx += w;
    });
    return { svg: g, h: ly - y + 30 };
  }
  if (v.type === 'hours') {
    const hrs = S.hours || [];
    const max = Math.max(1, ...hrs);
    const bw = W / 24;
    for (let i = 0; i < 24; i++) {
      const hh = Math.max(3, ((hrs[i] || 0) / max) * 170);
      g += `<rect x="${spR(SP_L + i * bw + 3)}" y="${spR(y + 170 - hh)}" width="${spR(bw - 6)}" height="${spR(hh)}" rx="3" fill="${i === v.peak ? tone : AL.dot}"/>`;
    }
    for (const i of [0, 6, 12, 18]) g += spText(SP_L + i * bw + 3, y + 206, String(i), 22, AL.mute);
    return { svg: g, h: 230 };
  }
  if (v.type === 'week') {
    const max = Math.max(1e-9, ...v.days.map((d) => d.share));
    const bw = W / 7;
    v.days.forEach((d, i) => {
      const hh = Math.max(4, (d.share / max) * 120);
      g += `<rect x="${spR(SP_L + i * bw + 18)}" y="${spR(y + 120 - hh)}" width="${spR(bw - 36)}" height="${spR(hh)}" rx="4" fill="${d.top ? tone : AL.dot}"/>`;
      g += spText(SP_L + i * bw + bw / 2, y + 156, d.label, 22, AL.mute, ' text-anchor="middle"');
    });
    return { svg: g, h: 180 };
  }
  if (v.type === 'heat') {
    const r = heatRects(S, { x: SP_L, y, w: W, ink: tone, paper: AL.paper, empty: AL.empty, mark: v.mark, until: report.elapsed });
    return { svg: r.svg, h: r.height + 20 };
  }
  if (v.type === 'weeks') {
    const inner = weeksSVG(report, book, v).svg;
    return { svg: inner.replace('<svg ', `<svg x="${SP_L}" y="${y}" width="${W}" height="${spR((W * 170) / 1000)}" `), h: (W * 170) / 1000 + 10 };
  }
  if (v.type === 'notes' || v.type === 'trivia') {
    const rows = v.rows.slice(0, v.type === 'trivia' ? 8 : 3);
    rows.forEach((ln, i) => {
      const yy = y + 40 + i * 64;
      g += `<circle cx="${SP_L + 6}" cy="${spR(yy - 10)}" r="4" fill="${tone}"/>`;
      g += spRich(SP_L + 28, yy, ln, spFit(spPlain(ln), 30, W - 40), AL.text, tone);
    });
    return { svg: g, h: rows.length * 64 + 20 };
  }
  if (v.type === 'span' || v.type === 'night') {
    // 一条细细的时间尺：从你开口（或会话开始）到它收工
    const from = v.type === 'night' ? v.from : Math.floor(v.from);
    const to = v.type === 'night' ? v.to : Math.ceil(v.to);
    const a = v.type === 'night' ? v.lu : v.from;
    const b = v.type === 'night' ? v.end : v.to;
    const X = (hh) => SP_L + ((hh - from) / Math.max(1, to - from)) * W;
    g += `<line x1="${SP_L}" y1="${y + 60}" x2="${SP_R}" y2="${y + 60}" stroke="${AL.line}" stroke-width="2"/>`;
    for (let hh = Math.ceil(from); hh <= to; hh++) {
      g += `<line x1="${spR(X(hh))}" y1="${y + 52}" x2="${spR(X(hh))}" y2="${y + 68}" stroke="${AL.dot}" stroke-width="1.5"/>`;
      g += spText(X(hh), y + 100, String(hh % 24), 20, AL.mute, ' text-anchor="middle"');
    }
    g += `<rect x="${spR(X(a))}" y="${y + 55}" width="${spR(Math.max(4, X(b) - X(a)))}" height="10" rx="5" fill="${tone}" opacity="0.85"/>`;
    g += `<circle cx="${spR(X(a))}" cy="${y + 60}" r="9" fill="${AL.paper}" stroke="${tone}" stroke-width="3"/>`;
    g += `<circle cx="${spR(X(b))}" cy="${y + 60}" r="9" fill="${tone}"/>`;
    const la = v.type === 'night' ? tr('nt.you') + ' ' + v.luText : v.fromText;
    const lb = v.type === 'night' ? tr('nt.it') + ' ' + v.endText : v.toText;
    // 两头的字挤不下时，开头那句挪到尺子下面
    const crowd = serifWidth(la) * 24 + serifWidth(lb) * 24 + 40 > X(b) - SP_L + (SP_R - X(b));
    const near = serifWidth(la) * 24 + 30 > X(b) - X(a) - serifWidth(lb) * 24;
    const low = crowd || near;
    g += spText(Math.max(SP_L, X(a) - 10), low ? y + 138 : y + 30, la, 24, AL.sub);
    g += spText(Math.min(SP_R, X(b) + 10), y + 30, lb, 24, AL.text, ' text-anchor="end" font-weight="600"');
    return { svg: g, h: low ? 160 : 130 };
  }
  if (v.type === 'wave') {
    // 封面的全年波形：一周一根柱子
    const weeks = S.weeks || [];
    const max = Math.max(1, ...weeks.map((w) => w.u));
    const bw = W / Math.max(1, weeks.length);
    weeks.forEach((w, i) => {
      const hh = w.u ? Math.max(4, (w.u / max) * 150) : 0;
      if (hh) g += `<rect x="${spR(SP_L + i * bw + 2)}" y="${spR(y + 150 - hh)}" width="${spR(Math.max(2, bw - 4))}" height="${spR(hh)}" rx="2" fill="${tone}" opacity="${spR(0.45 + 0.55 * Math.sqrt(w.u / max))}"/>`;
    });
    return { svg: g, h: 170 };
  }
  if (v.type === 'credits') {
    let yy = y + 20;
    for (const r of v.rows) {
      g += spText(540, yy, r.role, 22, AL.mute, ' text-anchor="middle" letter-spacing="4"');
      const names = r.names.join('  ·  ');
      g += spText(540, yy + 46, names, spFit(names, 32, W), AL.text, ' text-anchor="middle"');
      yy += 104;
    }
    if (v.egg) g += spText(540, yy + 20, v.egg, spFit(v.egg, 24, W), AL.sub, ' text-anchor="middle" font-style="italic"');
    return { svg: g, h: yy + 40 - y };
  }
  return { svg: '', h: 0 };
}

// 画「正」字一样的计数：五笔一组（四竖一斜），一笔一次；太多了一笔算几次，旁边小字写明
function spTally(n, y, tone) {
  const per = n > 350 ? Math.ceil(n / 350) : 1;
  const strokes = Math.ceil(n / per);
  const gw = 62;
  const cols = Math.floor((SP_R - SP_L) / gw);
  let g = '';
  const groups = Math.ceil(strokes / 5);
  for (let k = 0; k < groups; k++) {
    const x = SP_L + (k % cols) * gw;
    const yy = y + Math.floor(k / cols) * 64;
    const m = Math.min(5, strokes - k * 5);
    for (let j = 0; j < Math.min(4, m); j++) g += `<line x1="${x + 6 + j * 11}" y1="${yy}" x2="${x + 6 + j * 11}" y2="${yy + 40}" stroke="${tone}" stroke-width="3" stroke-linecap="round" opacity="0.8"/>`;
    if (m === 5) g += `<line x1="${x}" y1="${yy + 32}" x2="${x + 46}" y2="${yy + 8}" stroke="${tone}" stroke-width="3" stroke-linecap="round"/>`;
  }
  const h = Math.ceil(groups / cols) * 64;
  if (per > 1) g += spText(SP_L, y + h + 24, tr('sv.tally', per), 22, AL.mute);
  return { svg: g, h: h + (per > 1 ? 40 : 0) };
}

// 猜一猜存图：三张牌，答案那张翻开，另两张扣着（不写你说过的别的话）
function spCards(g0, y, tone) {
  const w = 250;
  const gap = (SP_R - SP_L - 3 * w) / 2;
  let g = '';
  for (let i = 0; i < 3; i++) {
    const x = SP_L + i * (w + gap);
    const ok = i === g0.correct;
    g += `<rect x="${spR(x)}" y="${y}" width="${w}" height="150" rx="14" fill="${ok ? tone : AL.card}" stroke="${ok ? tone : AL.line}" stroke-width="1.5"/>`;
    const t = ok ? g0.text : '?';
    g += spText(x + w / 2, y + 92, t, ok ? spFit(t, 44, w - 30) : 44, ok ? '#fbf8f3' : AL.dot, ' text-anchor="middle" font-weight="600"');
  }
  return { svg: g, h: 150 };
}

// 一页存成一张图。card：卡片（或网页、终端的「猜一猜」那一题）；o: { fontCSS, full }
export function pageSVG(report, book, card, o = {}) {
  const S = book.stats;
  const tone = toneOf(book.id, book.ink);
  const soft = `${tone}99`;
  let c = privateSafe(card, book, !!o.full);
  // 猜一猜：图上只写答案（口头禅那一个词），不写另外两个选项（那是你说过的别的话）
  if (c.id === 'guess' && c.guess) c = { ...c, big: c.guess.text, line: c.line, viz: [], after: c.guess.days != null ? tr('ct.lineD', numText(c.guess.days), numText(c.guess.n)) : tr('gs.n', c.guess.n) };
  if (c.id === 'title') c = { ...c, viz: (c.viz || []).filter((v) => v.type !== 'ring') };
  let g = `<rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${AL.line}" stroke-width="1.5"/>`;
  g += spText(SP_L, 136, c.kicker || '', 26, AL.mute, ' letter-spacing="3"');
  g += spText(SP_R, 136, tr('app') + ' · ' + report.year, 26, AL.mute, ' text-anchor="end"');
  g += `<line x1="${SP_L}" y1="168" x2="${SP_R}" y2="168" stroke="${AL.line}" stroke-width="1.5"/>`;
  let y = 250;
  if (c.id === 'title' && c.lead) {
    g += spText(SP_L, y, c.lead, 32, AL.sub);
    y += 30;
  }
  if (c.id === 'guess') {
    g += spText(SP_L, y, spPlain(c.line), spFit(spPlain(c.line), 34, SP_R - SP_L), AL.sub);
    y += 30;
  }
  const big = String(c.big || '');
  const num = c.kind === 'num';
  const unit = c.unit ? ' ' + c.unit : '';
  const room = SP_R - SP_L - (unit ? serifWidth(unit) * 44 + 10 : 0);
  const bs = spFit(big, num ? 190 : c.id === 'title' ? 150 : 132, room);
  y += bs * 0.98;
  g += spText(SP_L - 4, y, big, bs, num ? tone : c.id === 'title' || c.id === 'catch' || c.id === 'guess' ? tone : AL.text, num ? ' font-weight="300"' : ' font-weight="600"');
  if (unit) g += spText(SP_L + serifWidth(big) * bs + 10, y, unit.trim(), 44, AL.sub);
  y += 76 + (/[gjpqy]/.test(big) ? bs * 0.12 : 0); // 英文字母有下伸部分，下面那行让一让
  if (c.quip) {
    g += spText(SP_L, y, c.quip, spFit(c.quip, 40, SP_R - SP_L), AL.text);
    y += 58;
  }
  const line = c.id === 'guess' ? c.after : c.line;
  if (line) {
    const pl = spPlain(line);
    g += spRich(SP_L, y, line, spFit(pl, c.quip ? 30 : 36, SP_R - SP_L), c.quip ? AL.sub : AL.text, tone);
    y += 58;
  }
  y += 40;
  if (c.id === 'guess' && card.guess) {
    const r = spCards(card.guess, y, tone);
    g += r.svg;
    y += r.h + 60;
  }
  // 口头禅、猜一猜：说了几次就画几笔
  const times = c.id === 'guess' && card.guess ? card.guess.n : c.id === 'catch' ? c.n || 0 : 0;
  if (times > 0) {
    const r = spTally(times, y, tone);
    g += r.svg;
    y += r.h + 36;
  }
  for (const v of c.viz || []) {
    if (y > 1150) break;
    const r = spViz(v, { y, tone, soft, S, report, book });
    if (!r.h) continue;
    g += r.svg;
    y += r.h + 36;
  }
  // 底部小字：来一份你的
  g += `<line x1="${SP_L}" y1="1230" x2="${SP_R}" y2="1230" stroke="${AL.line}" stroke-width="1.2"/>`;
  g += spText(SP_L, 1272, tr('app') + ' · ' + PRODUCT.npx, 24, AL.mute, ' letter-spacing="1"');
  const style = (o.fontCSS || '') + `text{font-family:${SERIF}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><style>${style}</style><rect width="1080" height="1350" fill="${AL.paper}"/>${g}</svg>`;
}

// 存成什么名字：ai-nianlun-2026-night.png（聚合版不带工具名）
export function pageName(report, book, card, base, ext = 'svg') {
  return base + '-' + report.year + (book.id === 'all' ? '' : '-' + book.id) + '-' + (card ? card.id : 'page') + '.' + ext;
}
