// token 总量为什么比「你说的 + 它回的」大那么多：差额是每轮都要重读的上下文和缓存。
// 总量远大于它回的时，返回 { ctx 上下文和缓存的数, line 一句拆开的话 }；三项加起来就是总量，写出来的数也加得回去（numRest）。
// 有的家没记下你说了多少（youTok 和 you 不一样），就改拆成 输入 + 缓存 + 输出。
export function tokenSplit(S) {
  const T = S.totals;
  if (!T.tokens || T.tokens <= (T.out || 0) * 1.5) return null;
  const said = S.said;
  if (said && said.you >= 20 && said.youTok === said.you && T.tokens > said.you + T.out) {
    const ctx = numRest(T.tokens, [said.you, T.out]);
    return { ctx, line: tr('tok.split', num(T.tokens), ctx) };
  }
  return { ctx: '', line: tr('tok.splitIO', num(T.tokens), num(T.in), numRest(T.tokens, [T.in, T.out]), num(T.out)) };
}

// 两套风格（简约 / 详细）共用的数，以及「简约」的分享图。浏览器和 Node 都能跑。
// 终端（src/cli/styles.js）、网页（web/app.js）、分享图都从这里拿，保证几处说的是同一件事。文字全部来自 i18n.js。
// 「详细」在网页上是画册（web/album.js），分享图是画册卡（album.js 的 albumSVG）。

import { heatLevels, heatOf, mixHex, weekGrid } from './color.js';
import { clockWord, dateOf, dayText, hourText, mdOf, money, monthName, num, numRest, pct, prettyModel, ratioText, spanText, timesText } from './fmt.js';
import { PRODUCT, tr } from './i18n.js';
import { albumSVG } from './album.js';
import { accentOf, FONT_STACK, monthCols, PALETTE } from './share.js';
import { monthDays } from './time.js';

export const STYLE_IDS = ['minimal', 'detailed'];
// 旧名字照样认：usage（用量面板）= 简约，album（画册）= 详细；收起来的小票、热力图也落到简约
const ALIAS = { usage: 'minimal', dashboard: 'minimal', panel: 'minimal', receipt: 'minimal', heat: 'minimal', fetch: 'minimal', simple: 'minimal', album: 'detailed', folio: 'detailed', full: 'detailed' };
export function normStyle(s) {
  const k = String(s || '').toLowerCase();
  return STYLE_IDS.includes(k) ? k : ALIAS[k] || null;
}
// 名字和说明按当前语言现取，所以写成 getter
export const STYLES = STYLE_IDS.map((id) => ({
  id,
  get name() {
    return tr('st.' + id);
  },
  get note() {
    return tr('st.' + id + '.note');
  },
}));
export const styleName = (id) => tr('st.' + (normStyle(id) || 'minimal'));

// 模型、各家没有自己颜色时用的一组低饱和色
export const SERIES = ['#b5694a', '#5f86a6', '#6f8f5a', '#b0904a', '#8a72a8', '#8a8178'];

export const moneyText = money;
export const mdText = mdOf;

export function durText(ms) {
  if (!ms) return '—';
  const m = Math.round(ms / 60000);
  if (m < 60) return tr('u.min', Math.max(1, m));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return tr('u.hm', h, r && h < 10 ? r : 0);
}

// 把一段文字里的数字按比例 e 缩小，用来做「从 0 滚到最终值」；小数位、千分位保持原样
export function rollText(s, e) {
  if (e >= 1) return s;
  return String(s).replace(/\d[\d,]*(\.\d+)?/g, (m) => {
    const dec = (m.split('.')[1] || '').length;
    const v = parseFloat(m.replace(/,/g, '')) * e;
    return m.includes(',') ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
  });
}

// 趣味换算：它回你的 token 够印几本书（书架按语言换成读者熟悉的书）
export function funLine(S) {
  const said = S.said || {};
  const it = said.it || S.totals.chars || 0;
  for (const b of tr('shelf')) {
    const n = it / b.size;
    if (n >= 1.5) return tr('fun.book', n >= 10 ? Math.round(n).toLocaleString('en-US') : n.toFixed(1).replace(/\.0$/, ''), b);
  }
  const u = S.totals.uchars || 0;
  const per = tr('essayTokens');
  if (u >= per * 2) return tr('fun.essay', Math.round(u / per));
  return '';
}

// 今天往回数连着来了几天（今天还没来就从昨天数）
function streakNow(S, elapsed) {
  let i = Math.min(S.cal.length, elapsed || S.cal.length) - 1;
  if (i >= 0 && !S.cal[i]) i--;
  let n = 0;
  while (i >= 0 && S.cal[i] > 0) {
    n++;
    i--;
  }
  return n;
}

// 画册的针织热力用：一年切成上下两半（1–6 月、7–12 月），各自一张周格子，格子才能画得大
export function halfGrids(year) {
  const md = monthDays(year);
  const mid = md.slice(0, 6).reduce((a, b) => a + b, 0);
  const total = md.reduce((a, b) => a + b, 0);
  return [
    [0, mid, 0],
    [mid, total, 6],
  ].map(([from, to, m0]) => {
    const wd0 = (new Date(Date.UTC(year, 0, 1 + from)).getUTCDay() + 6) % 7;
    const at = (i) => ({ x: Math.floor((wd0 + i - from) / 7), y: (wd0 + i - from) % 7 });
    const months = [];
    let d = from;
    for (let m = m0; m < m0 + 6; m++) {
      months.push({ m, x: at(d).x });
      d += md[m];
    }
    return { from, to, wd0, cols: Math.ceil((wd0 + to - from) / 7), at, months };
  });
}

export function whoOf(report) {
  return report.who || tr('you');
}

export function panelData(report, book) {
  const S = book.stats;
  const T = S.totals;
  const who = whoOf(report);
  const multi = book.id === 'all';
  const sub = (multi ? tr('sub.multi', who, book.mix.list.length) : tr('sub.one', who, book.name)) + (report.machines > 1 ? tr('sub.machines', report.machines) : '');
  const passed = Math.max(S.activeDays, Math.min(S.cal.length, report.elapsed || S.cal.length));
  const favM = S.models.find((m) => m.a > 0) || null;
  const cost = S.cost && S.cost.priced && S.cost.cny >= 1 ? S.cost.cny : 0;
  const bookOf = (id) => report.books.find((b) => b.id === id);
  const sources = multi
    ? book.mix.list.map((s) => {
        const b = bookOf(s.id);
        const bs = b ? b.stats : null;
        return { id: s.id, name: s.name, ink: b ? b.ink : '#8a8178', share: s.share, u: s.u, a: s.a, days: s.days, tokens: s.tokens, cny: bs && bs.cost && bs.cost.priced ? bs.cost.cny : 0, said: bs ? bs.said : null };
      })
    : [{ id: book.id, name: book.name, ink: book.ink, share: 1, u: T.u, a: T.a, days: S.activeDays, tokens: T.tokens, cny: cost, said: S.said }];
  const models = S.models
    .filter((m) => m.a > 0)
    .map((m, i) => ({ name: prettyModel(m.name), share: m.share, a: m.a, inTok: m.in + m.cr + m.cw, out: m.out, m: m.m, cny: m.cny, ink: SERIES[i % SERIES.length] }));
  if (models.length) models[0].ink = accentOf(book);
  const L = S.late && S.late.key ? S.late : null;
  // 主力：多家时是用得最多的那家（名字和卡片上同一个叫法），带上主力模型；一家时是主力模型
  const main = multi && book.mix.list.length >= 2 ? { name: book.mix.list[0].name, share: book.mix.list[0].share, model: favM ? prettyModel(favM.name) : '' } : favM ? { name: prettyModel(favM.name), share: favM.share, model: '' } : null;
  const tokSplit = tokenSplit(S);
  return {
    main,
    tokSplit,
    year: report.year,
    who,
    sub,
    multi,
    ink: accentOf(book),
    fav: favM ? prettyModel(favM.name) : '',
    favShare: favM ? favM.share : 0,
    tokens: T.tokens,
    u: T.u,
    a: T.a,
    sessions: T.sessions,
    longest: S.longestSes ? S.longestSes.act : 0,
    streakNow: streakNow(S, report.elapsed),
    streakMax: S.streak.len,
    activeDays: S.activeDays,
    passed,
    busiest: S.busiest ? S.busiest.key : '',
    busiestU: S.busiest ? S.busiest.u : 0,
    peak: S.peakHour,
    hours: S.hours,
    // 最晚收工：「凌晨 3:42」和「11/19」
    late: L ? clockWord(L.h, L.min) : '',
    lateDay: L ? mdOf(L.key) : '',
    cost,
    said: S.said || { you: 0, it: 0, ratio: 0 },
    uchars: T.uchars,
    fun: funLine(S),
    title: book.title ? book.title.name : '',
    quip: book.title ? book.title.quip || '' : '',
    proof: book.title ? book.title.proof || '' : '',
    sources,
    models,
    projects: S.projects.filter((p) => p.name !== '主目录'),
    cmds: S.cmds,
    file: S.topFiles && S.topFiles[0] && S.topFiles[0].n >= 5 ? S.topFiles[0] : null,
    today: report.todayKey ? dateOf(report.todayKey) : '',
    elapsed: report.elapsed,
    peakWeek: S.peakWeek && S.peakWeek.u >= 20 ? S.peakWeek : null,
    peakMonth: S.peakMonth || null,
  };
}

// 「简约」总览下面一行：最拼的一周、最拼的一个月（不带项目名）
export function peakLines(P) {
  if (!P.peakWeek || !P.peakMonth) return [];
  const w = P.peakWeek;
  return [tr('pn.peakWeek', w.no, spanText(w.from, w.to), num(w.u), timesText(w.x)), tr('pn.peakMonth', monthName(P.peakMonth.m - 1), num(P.peakMonth.u))];
}

// 抬头右边那句：「截至 12 月 5 日」或「2026 全年」
export const asOfText = (P) => (P.today ? tr('asof', P.today) : tr('fullYear', P.year));

// ---------- 主角数字：你今年给 AI 发了多少条消息（一年下来最有分量、也最好懂的那个数） ----------
// 消息是你亲手发的每一条；会话是一次打开算一个，作配角。没有消息记录（只有回复）的就写开工天数。
export function heroOf(P) {
  if (P.u) return { kick: tr('pn.heroKick'), big: P.u.toLocaleString('en-US'), unit: tr('pn.heroUnit') };
  return { kick: tr('al.c.days'), big: String(P.activeDays), unit: tr('u.days', P.activeDays).replace(/^\S+\s*/, '') };
}

// ---------- 成绩单：两列八个数 ----------
// 返回 [[键, 值, 要不要滚动], …]，两个一行
export function scoreGrid(P) {
  const late = P.late ? [tr('pn.late'), P.late + ' · ' + P.lateDay, false] : [tr('pn.peak'), hourText(P.peak), false];
  const cells = [
    [tr('pn.sessions'), tr('pn.sessionsV', num(P.sessions)), true],
    // 第四项是给网页的小注：token 总量含缓存读（和 CC Switch、Codex 对数时最常见的误会）
    P.tokens ? [tr('pn.tokens'), num(P.tokens), true, tr('tok.note')] : [tr('pn.replies'), tr('u.replies', num(P.a)), true],
    [tr('pn.active'), tr('u.dayOf', P.activeDays, P.passed), true],
    [tr('pn.streakMax'), tr('u.days', P.streakMax), true],
    [tr('pn.fav'), P.fav || '—', false],
    [tr('pn.busiest'), dayText(P.busiest), false],
    late,
    P.cost ? [tr('pn.cost'), money(P.cost), true] : [tr('pn.streakNow'), tr('u.days', P.streakNow), true],
  ];
  // 没有消息记录时主角已经是开工天数，这一格换成最长的会话
  if (!P.u) cells[2] = [tr('pn.longest'), durText(P.longest), false];
  return cells;
}

// 「你说了 约 X token · 它回了 Y token · 1 : N」拆成几段，界面各自上色
export function saidParts(P) {
  const s = P.said;
  if (s.ratio) return [{ k: tr('pn.youSaid'), v: tr('u.estTokens', num(s.you)), est: true, n: num(s.you) }, { k: tr('pn.itSaid'), v: tr('u.tokens', num(s.it)), n: num(s.it) }, { k: tr('pn.ratio'), v: ratioText(s.ratio), hi: true }];
  if (s.you >= 20) return [{ k: tr('pn.youSaid'), v: tr('u.estTokens', num(s.you)), est: true, n: num(s.you) }, { k: tr('pn.youTyped'), v: tr('u.chars', num(P.uchars)), chars: true, n: num(P.uchars) }];
  return [];
}

// 大号数字 + 下面一行小字：「约 1.2 万 token」→ 1.2 万 / token
export function saidBig(p) {
  if (p.hi) return { big: p.v, small: tr('pn.ratioSmall') };
  if (!p.n) return { big: p.v, small: '' };
  return { big: p.n, small: p.chars ? tr('pn.charWord') : tr('pn.tokenWord') };
}

// 命令榜按大命令归组：git status / git diff / git commit 合成一行 git，后面写前三个子命令各几次
export function cmdGroups(cmds) {
  const map = new Map();
  for (const [c, n] of cmds) {
    const sp = c.indexOf(' ');
    const head = sp > 0 ? c.slice(0, sp) : c;
    const g = map.get(head) || { name: head, n: 0, subs: [] };
    g.n += n;
    if (sp > 0) g.subs.push([c.slice(sp + 1), n]);
    map.set(head, g);
  }
  return [...map.values()]
    .sort((a, b) => b.n - a.n)
    .map((g) => ({ name: g.name, n: g.n, note: g.subs.length >= 2 ? g.subs.slice(0, 3).map(([s, n]) => s + ' ' + num(n)).join(' / ') : '' }));
}

// ---------- 「详细」多出来的几块：项目榜、命令榜、活跃高峰、各家（或模型）占比、砸得最狠的文件 ----------
// 每块 { id, head 小标题, note 标题旁的小字, rows: [{ label, value, text }], priv 有没有用户自己的内容 }
export function detailBlocks(P) {
  const out = [];
  if (P.projects.length >= 1) out.push({ id: 'projects', head: tr('k.projects'), priv: true, rows: P.projects.slice(0, 3).map((p) => ({ label: p.name, value: p.days, text: tr('u.days', p.days) })) });
  const groups = cmdGroups(P.cmds || []);
  if (groups.length >= 1) out.push({ id: 'commands', head: tr('k.commands'), rows: groups.slice(0, 3).map((g) => ({ label: g.name, value: g.n, text: '×' + num(g.n) })) });
  out.push({ id: 'peak', head: tr('k.clock'), note: hourText(P.peak), hours: P.hours, peak: P.peak });
  const mix = P.multi && P.sources.length >= 2 ? P.sources.map((s) => ({ label: s.name, value: s.share, text: pct(s.share) })) : P.models.map((m) => ({ label: m.name, value: m.share, text: pct(m.share) }));
  if (mix.length >= 1) out.push({ id: 'mix', head: P.multi && P.sources.length >= 2 ? tr('k.rankAI') : tr('k.rankModel'), rows: mix.slice(0, 3) });
  if (P.file) out.push({ id: 'file', head: tr('k.file'), priv: true, line: tr('pn.fileV', P.file.name, num(P.file.n)), note: tr('f.fileLinesV', num(P.file.add), num(P.file.del)) });
  return out;
}

// 分享物底部那行「来一份你的：npx ai-nianlun」，再加仓库地址（有的话）
export const getYours = () => tr('sh.getYours', PRODUCT.npx);

// ---------- 分享图（1080×1350，自包含 SVG） ----------
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const svgT = (x, y, s, size, fill, extra = '') => `<text x="${typeof x === 'number' ? x.toFixed(0) : x}" y="${typeof y === 'number' ? y.toFixed(0) : y}" font-size="${size}" fill="${fill}"${extra}>${xmlEsc(s)}</text>`;
// 估算一段字在等宽字体里有多宽（字号为 1 时）：汉字一格，其余半格多一点
const textW = (s) => {
  let w = 0;
  for (const ch of String(s)) w += ch.codePointAt(0) > 0x2e80 ? 1 : 0.6;
  return w;
};
// 字号：不超过 size，也不让这段字超出 room 像素宽（英文版的长句子不会冲出卡片）
const fitSize = (s, size, room) => Math.max(12, Math.min(size, Math.floor(room / Math.max(0.1, textW(s)))));
// 「{高亮}普通」的一行字：高亮部分用强调色加粗
const richT = (x, y, line, size, fill, hi, extra = '') => {
  const parts = String(line).split(/[{}]/);
  const spans = parts.map((t, i) => (i % 2 ? `<tspan fill="${hi}" font-weight="700">${xmlEsc(t)}</tspan>` : xmlEsc(t))).join('');
  return `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" font-size="${size}" fill="${fill}"${extra}>${spans}</text>`;
};
const svgWrap = (body, o, bg) => {
  const style = (o.fontCSS || '') + `text{font-family:${FONT_STACK}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><style>${style}</style><rect width="1080" height="1350" fill="${bg}"/>${body}</svg>`;
};

// 底部的「一键上手」条：深色药丸里写命令，旁边写仓库地址
function ctaSVG(y, ink, dark = '#2f2c28') {
  const text = getYours();
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? 30 : 17.4;
  w += 64;
  const x = 540 - w / 2;
  let g = `<rect x="${x.toFixed(0)}" y="${y - 44}" width="${w.toFixed(0)}" height="64" rx="32" fill="${dark}"/>`;
  g += svgT(540, y - 1, text, 30, '#f6f3ec', ' text-anchor="middle" font-weight="700"');
  if (PRODUCT.home) g += svgT(540, y + 50, PRODUCT.home.replace(/^https?:\/\//, ''), 22, ink, ' text-anchor="middle"');
  return g;
}

// 热力图：空的那天是一个小点，忙的天是方块，越忙越浓
export function heatDots(S, o) {
  const n = S.cal.length;
  const grid = weekGrid(S.year, n);
  const pitch = o.w / grid.cols;
  const cell = pitch * 0.78;
  const lv = heatLevels(heatOf(S));
  let out = '';
  for (let i = 0; i < Math.min(n, o.until || n); i++) {
    const { x, y } = grid.at(i);
    const px = o.x + x * pitch;
    const py = o.y + y * pitch;
    const cls = o.cls ? ` class="${o.cls}" style="--k:${x}"` : '';
    if (!lv[i]) out += `<circle cx="${(px + cell / 2).toFixed(1)}" cy="${(py + cell / 2).toFixed(1)}" r="${(pitch * 0.09).toFixed(1)}" fill="${o.dot}"${cls}/>`;
    else out += `<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="${(cell * 0.16).toFixed(1)}" fill="${mixHex(o.paper, o.ink, [0, 0.28, 0.5, 0.74, 1][lv[i]])}"${cls}/>`;
  }
  return { svg: out, height: 7 * pitch, pitch, cols: grid.cols };
}

// 简约分享图底部那一排数：会话 · 开工 · token · 折合（缺哪样就补最长连续）
export function shareStats(P) {
  const out = [{ v: num(P.sessions), k: tr('al.c.sessions') }, { v: String(P.activeDays), k: tr('al.c.days') }];
  if (P.tokens) out.push({ v: num(P.tokens), k: tr('al.c.tokens'), n: tr('al.c.tokensNote') }); // 名目下面再一行小字：含上下文和缓存
  if (P.cost) out.push({ v: money(P.cost), k: tr('al.c.cost') });
  if (out.length < 4) out.push({ v: String(P.streakMax), k: tr('al.c.streak') });
  if (!P.u) out[1] = { v: num(P.a), k: tr('g.replies') };
  return out.slice(0, 4);
}

// ---------- 分享图：简约 ----------
// 一张海报：上面一个主角数字（你发了多少条消息）和年度称号，中间一条整年热力图，底下一排四个配角数字。
export function minimalSVG(report, book, o = {}) {
  const P = panelData(report, book);
  const C = PALETTE;
  const ink = P.ink;
  const L = 104;
  const R = 976;
  let g = `<rect x="40" y="40" width="1000" height="1180" rx="26" fill="${C.win}" stroke="${C.edge}" stroke-width="2"/>`;
  // 抬头
  g += svgT(L, 134, tr('app') + ' ' + P.year, 40, C.text, ' font-weight="700"');
  g += svgT(R, 134, asOfText(P), 24, C.mute, ' text-anchor="end"');
  g += svgT(L, 178, P.sub, 26, C.sub);
  g += `<line x1="${L}" y1="214" x2="${R}" y2="214" stroke="${C.line}" stroke-width="2"/>`;
  // 主角数字：数字大，单位小一号跟在后面
  const hero = heroOf(P);
  g += svgT(L, 296, hero.kick, 30, C.mute);
  const unitRatio = 0.24;
  const bs = Math.min(250, Math.floor((R - L) / (textW(hero.big) + textW(hero.unit) * unitRatio + 0.3)));
  const hy = 296 + bs * 0.86;
  g += `<text x="${L - bs * 0.04}" y="${hy.toFixed(0)}" font-size="${bs}" fill="${ink}" font-weight="700" letter-spacing="${(-bs * 0.03).toFixed(1)}">${xmlEsc(hero.big)}<tspan font-size="${Math.round(bs * unitRatio)}" dx="${Math.round(bs * 0.1)}" fill="${C.text}" font-weight="700" letter-spacing="0">${xmlEsc(hero.unit)}</tspan></text>`;
  // 年度称号：药丸里写名字，旁边一句判词，下面一行证据
  let y = hy + 64;
  if (P.title) {
    const ts = fitSize(P.title, 38, 520);
    const tw = textW(P.title) * ts + 60;
    g += `<rect x="${L}" y="${y.toFixed(0)}" width="${tw.toFixed(0)}" height="72" rx="36" fill="${ink}"/>`;
    g += svgT(L + tw / 2, y + 49, P.title, ts, '#fbf8f3', ' text-anchor="middle" font-weight="700"');
    if (P.quip) g += svgT(L + tw + 28, y + 48, P.quip, fitSize(P.quip, 32, R - L - tw - 28), C.text);
    if (P.proof) g += richT(L, y + 126, P.proof, fitSize(P.proof.replace(/[{}]/g, ''), 26, R - L), C.sub, ink);
    y += P.proof ? 126 : 72;
  }
  // 最晚收工 · 最长连续；再一行主力工具
  const l2 = tr('sh.line2', P.late ? tr('sh.late', '{' + P.late + '}', P.lateDay) : '', P.streakMax >= 2 ? '{' + P.streakMax + '}' : 0);
  if (l2) {
    y += P.title ? 50 : 64;
    g += richT(L, y, l2, fitSize(l2.replace(/[{}]/g, ''), 26, R - L), C.sub, ink);
  }
  if (P.main) {
    const l3 = tr('sh.mainImg', '{' + P.main.name + '}', pct(P.main.share), P.main.model);
    y += 46;
    g += richT(L, y, l3, fitSize(l3.replace(/[{}]/g, ''), 26, R - L), C.sub, ink);
  }
  // 整年热力图
  const S = book.stats;
  const cols = weekGrid(P.year, S.cal.length).cols;
  const hx = L + 52;
  const hw = R - hx;
  // 剩下的空白一半放在称号和热力图之间、一半留在底下，不让中间空一大块
  const dotsH = heatDots(S, { x: hx, y: 0, w: hw, ink, paper: C.win, dot: '#cfcac0', until: report.elapsed }).height;
  const free = Math.max(0, 1220 - 64 - (y + 82 + dotsH + 46 + 114));
  const top = Math.round(y + 82 + free * 0.45);
  monthCols(P.year).forEach((x, m) => {
    g += svgT(hx + (x * hw) / cols, top - 14, monthName(m), 18, C.mute);
  });
  const heat = heatDots(S, { x: hx, y: top, w: hw, ink, paper: C.win, dot: '#cfcac0', until: report.elapsed });
  [1, 3, 5].forEach((d, i) => (g += svgT(L, top + (i * 2 + 0.78) * heat.pitch, tr('wd.short')[d - 1], 18, C.mute)));
  g += heat.svg;
  // 底下一排四个数
  const sy = top + heat.height + 46;
  g += `<line x1="${L}" y1="${sy}" x2="${R}" y2="${sy}" stroke="${C.line}" stroke-width="2"/>`;
  const st = shareStats(P);
  const cw = (R - L) / st.length;
  st.forEach((s, i) => {
    const x = L + i * cw;
    g += svgT(x, sy + 78, s.v, fitSize(s.v, 50, cw - 24), C.text, ' font-weight="700"');
    g += svgT(x, sy + 114, s.k, fitSize(s.k, 22, cw - 16), C.mute);
    if (s.n) g += svgT(x, sy + 142, s.n, fitSize(s.n, 17, cw - 16), C.mute);
  });
  g += ctaSVG(1290, ink);
  return svgWrap(g, o, C.page);
}

// 按风格出分享图：简约是上面这张，详细是画册卡
export function styledShareSVG(report, book, o = {}) {
  return normStyle(o.style) === 'detailed' ? albumSVG(report, book, o) : minimalSVG(report, book, o);
}
