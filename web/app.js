// AI 年轮 · 网页版。两套风格：「详细」（默认，画册，web/album.js）和「简约」（一张用量面板），
// 右上角一个两段式开关切换，当前那段高亮；语言也是「中 | EN」两段式。没有框架，没有打包；数和终端版、分享图用的是同一份。

import { monthName, num } from '../src/core/fmt.js';
import { getLang, PRODUCT, setHome, tr, useLang } from '../src/core/i18n.js';
import { mixHex, weekGrid } from '../src/core/color.js';
import { accentOf, monthCols, PALETTE, SHARE_H, SHARE_W, shareText } from '../src/core/share.js';
import { heatDots, heroOf, normStyle, panelData, peakLines, saidBig, saidParts, scoreGrid, styledShareSVG } from '../src/core/panel.js';
import { toneOf } from '../src/core/album.js';
import { pageName, pageSVG, withTitle } from '../src/core/page.js';
import { h, R, rollIn, toast } from './dom.js';
import { albumEl } from './album.js';

const $app = document.getElementById('app');
let report = null;
const cur = { book: null, style: 'detailed', tab: 0, page: 0 };
let fontData = null;
let viewEl = null;
let albumNow = null;

// 开关上的顺序：简约 | 详细
const LAYOUTS = () => [
  { id: 'minimal', name: tr('st.minimal') },
  { id: 'detailed', name: tr('st.detailed') },
];
const bookOf = (id) => (id === 'all' ? report.all : report.books.find((b) => b.id === id));
const shelf = () => (report.all ? [report.all, ...report.books] : report.books);

// 换内容：旧的先退场，新的再进场（成对，不硬切）
function swap(box, make) {
  const old = box.firstElementChild;
  const put = () => {
    const el = make();
    box.replaceChildren(el);
    rollIn(el);
  };
  if (!old) return put();
  old.classList.add('out');
  setTimeout(put, 380);
}

function stagger(nodes) {
  nodes.forEach((n, i) => n && n.style && n.style.setProperty('--i', i));
  return nodes;
}

// ---------- 顶栏：左边名字，右边「换一本」菜单和两个两段式开关（简约 | 详细、中 | EN） ----------
function menu(label, items, aria) {
  const list = h('ul', { class: 'pop', role: 'menu' });
  const btn = h('button', { class: 'pick', 'aria-label': aria, 'aria-haspopup': 'true', onclick: (e) => (e.stopPropagation(), wrap.classList.toggle('open')) }, label, h('i', { class: 'caret' }));
  for (const it of items) list.append(h('li', null, h('button', { role: 'menuitem', class: it.on ? 'on' : '', style: it.tone ? '--c:' + it.tone : null, onclick: () => (wrap.classList.remove('open'), it.go()) }, it.tone ? h('i', { class: 'sw' }) : null, it.name)));
  const wrap = h('div', { class: 'menu' }, btn, list);
  return wrap;
}
document.addEventListener('click', () => document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')));

// 两段式开关：当前那段高亮（aria-pressed），点另一段才切
function seg(items, aria, cls = '') {
  return h(
    'div',
    { class: 'seg ' + cls, role: 'group', 'aria-label': aria },
    items.map((it) => h('button', { type: 'button', class: it.on ? 'on' : '', 'aria-pressed': it.on ? 'true' : 'false', lang: it.lang || null, onclick: () => !it.on && it.go() }, it.name))
  );
}

function topbar() {
  const books = shelf().map((b) => ({ name: b.name, tone: toneOf(b.id, b.ink), on: b.id === cur.book.id, go: () => go({ book: b.id }) }));
  const looks = LAYOUTS().map((s) => ({ name: s.name, on: s.id === cur.style, go: () => go({ style: s.id }) }));
  const langs = [
    { name: '中', lang: 'zh-CN', on: getLang() === 'zh', go: () => switchLang('zh') },
    { name: 'EN', lang: 'en', on: getLang() === 'en', go: () => switchLang('en') },
  ];
  return h(
    'header',
    { class: 'top' },
    h('div', { class: 'brand' }, tr('app'), h('span', null, String(report.year))),
    h(
      'div',
      { class: 'ctl' },
      shelf().length > 1 ? menu(cur.book.name, books, tr('w.booksAria')) : null,
      seg(looks, tr('w.stylesAria'), 'looks'),
      seg(langs, tr('w.langAria'), 'langs')
    )
  );
}

// 自己换的年度称号：按年份和哪一本记在这台电脑上（只记称号的编号，中英文通用）
const titleKey = (b) => 'nianlun-title:' + report.year + ':' + b.id;
function picked(b) {
  try {
    const id = localStorage.getItem(titleKey(b));
    return (id && withTitle(b, id)) || b;
  } catch {
    return b;
  }
}
// 换完称号整本重画，停在称号页、直接摊开（不再揭晓一遍）
let justPicked = false;
const revealed = () => {
  const v = justPicked;
  justPicked = false;
  return v;
};
function setTitle(b, id, name) {
  try {
    localStorage.setItem(titleKey(b), id);
  } catch {}
  toast(tr('cl.set', name));
  justPicked = true;
  render();
}

// 存这一页：一页一张图（1080×1350，手机一屏）；封面和分享页存的是分享图
async function savePage(book, page) {
  if (!page || !page.card) return savePNG(book, 'detailed', tr('al.savedPage'));
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pageSVG(report, book, page.card, { fontCSS: fontCSSOf(await fonts()) }));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = SHARE_W;
  c.height = SHARE_H;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  const a = h('a', { href: URL.createObjectURL(blob), download: pageName(report, book, page.card, tr('v.fileBase'), 'png') });
  document.body.append(a);
  a.click();
  setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 2000);
  toast(tr('al.savedPage'));
}

function render() {
  history.replaceState(null, '', location.pathname + location.search + '#/' + cur.book.id + '/' + cur.style);
  document.documentElement.style.setProperty('--ink', accentOf(cur.book));
  document.documentElement.style.setProperty('--soft', mixHex(PALETTE.win, accentOf(cur.book), 0.12));
  document.documentElement.style.setProperty('--tone', toneOf(cur.book.id, cur.book.ink));
  const album = cur.style === 'detailed';
  document.body.classList.toggle('is-album', album);
  albumNow = null;
  viewEl = h('div', { class: 'view' + (album ? ' view-album' : '') });
  $app.replaceChildren(topbar(), viewEl);
  if (album) {
    // 翻到第几页写进网址（#/all/album/3），刷新或分享链接都回到这一页
    albumNow = albumEl(report, picked(cur.book), { copyImg: (b) => copyPNG(b, 'detailed'), save: (b) => savePNG(b, 'detailed'), copy: copyText, preview, savePage, setTitle, revealed }, cur.page, (i) => {
      cur.page = i;
      history.replaceState(null, '', location.pathname + location.search + '#/' + cur.book.id + '/detailed' + (i ? '/' + (i + 1) : ''));
    });
    viewEl.append(albumNow);
  } else {
    swap(viewEl, () => usageEl(picked(cur.book)));
  }
}

// 换一本、换版式：整页先退场再进场
function go(next) {
  const changed = (next.book && next.book !== cur.book.id) || (next.style && next.style !== cur.style);
  if (!changed) return;
  if (next.book) cur.book = bookOf(next.book) || cur.book;
  if (next.style) cur.style = next.style;
  cur.tab = 0;
  cur.page = next.style ? cur.page : 0;
  const v = document.querySelector('.view');
  if (v) {
    v.classList.add('leaving');
    setTimeout(render, 420);
  } else render();
}

// 演示数据按语言各有一份（项目名、口头禅跟着语言走）：网页嵌着的、或者从本机服务按语言取
async function demoFor(lang) {
  if (window.__REPORTS__) return window.__REPORTS__[lang] || null;
  try {
    return await (await fetch('/api/report?lang=' + lang)).json();
  } catch {
    return null;
  }
}

// 换语言：报告里每本都带着中英两份卡片，换过来重画一遍，记住选择。演示数据整份换成那种语言的。
async function switchLang(lang) {
  if (report.demo) {
    const r = await demoFor(lang);
    if (r) report = r;
  }
  useLang(report, lang);
  try {
    localStorage.setItem('nianlun-lang', lang);
  } catch {}
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  document.title = tr('app') + ' · ' + report.year;
  cur.book = bookOf(cur.book.id) || shelf()[0];
  const v = document.querySelector('.view');
  if (v) {
    v.classList.add('leaving');
    setTimeout(render, 420);
  } else render();
}

// ---------- 分享：详细出画册卡，简约出简约那张 ----------
async function fonts() {
  if (fontData) return fontData;
  if (window.__FONTS__) return (fontData = window.__FONTS__);
  const toURL = async (u) => {
    const b = await (await fetch(u)).blob();
    return await new Promise((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.readAsDataURL(b);
    });
  };
  fontData = {};
  for (const k of ['mono', 'sans', 'serif'])
    try {
      fontData[k] = await toURL((window.__FONTDIR__ || 'fonts/') + k + '.woff2'); // 在线演示站的英文页在子目录里，字体目录由页面给
    } catch {}
  return fontData;
}

function fontCSSOf(f) {
  let css = '';
  if (f.mono) css += `@font-face{font-family:'NL Mono';src:url(${f.mono}) format('woff2');font-weight:200 700}`;
  if (f.sans) css += `@font-face{font-family:'NL Sans';src:url(${f.sans}) format('woff2');font-weight:100 900}`;
  if (f.serif) css += `@font-face{font-family:'NL Serif';src:url(${f.serif}) format('woff2');font-weight:200 900}`;
  return css;
}

async function shareSVG(book, style) {
  const fontCSS = fontCSSOf(await fonts());
  return styledShareSVG(report, book, { style, fontCSS });
}

async function preview(book) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await shareSVG(book, 'detailed'));
}

// 分享图画成 PNG（两倍清晰度）
async function pngBlob(book, style) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await shareSVG(book, style));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = SHARE_W * 2;
  c.height = SHARE_H * 2;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return await new Promise((ok) => c.toBlob(ok, 'image/png'));
}

async function savePNG(book, style, msg = tr('w.saved')) {
  const blob = await pngBlob(book, style);
  const a = h('a', { href: URL.createObjectURL(blob), download: `${tr('v.fileBase')}-${report.year}${book.id === 'all' ? '' : '-' + book.id}${style === 'minimal' ? '' : '-' + style}.png` });
  document.body.append(a);
  a.click();
  setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 2000);
  toast(msg);
}

// 复制图片：图片本身进剪贴板，去微信里直接粘贴。浏览器不支持（或不让）就退回保存到「下载」，并照实说。
// ClipboardItem 里放 Promise：Safari 要求在点击的那一下同步调用 clipboard.write，图片可以稍后画好。
async function copyPNG(book, style) {
  try {
    if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === 'undefined') throw new Error('no clipboard');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(book, style) })]);
    toast(tr('w.imgCopied'));
  } catch {
    await savePNG(book, style, tr('w.imgFallback'));
  }
}

async function copyText(book) {
  const text = shareText(report, book, {});
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' }, text);
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(tr('w.copiedT'));
}

// 主按钮是「复制图片」；保存图片次之；文字版降成最不起眼的一个
const acts = (book, style) => h('div', { class: 'acts' }, h('button', { class: 'main', onclick: () => copyPNG(book, style) }, tr('w.copyImg')), h('button', { onclick: () => savePNG(book, style) }, tr('w.save')), h('button', { class: 'minor', onclick: () => copyText(book) }, tr('w.copy')));

// ---------- 简约：一张用量面板 ----------
function usageHeat(book, P) {
  const S = book.stats;
  const left = 34;
  const top = 26;
  const w = 1000 - left;
  const r = heatDots(S, { x: left, y: top, w, ink: P.ink, paper: PALETTE.win, dot: '#cbc6bb', until: report.elapsed, cls: 'hc' });
  const cols = weekGrid(S.year, S.cal.length).cols;
  const months = monthCols(S.year)
    .map((x, m) => (m % 2 ? '' : `<text x="${(left + (x * w) / cols).toFixed(0)}" y="16">${monthName(m)}</text>`))
    .join('');
  const days = [0, 2, 4].map((k) => tr('wd.short')[k]).map((d, i) => `<text x="0" y="${(top + (i * 2 + 0.78) * r.pitch).toFixed(0)}">${d}</text>`).join('');
  return h('div', { class: 'heat', html: `<svg viewBox="0 0 1000 ${(top + r.height).toFixed(0)}">${months}${days}${r.svg}</svg>` });
}

function legendEl(ink) {
  return h('div', { class: 'hlegend' }, tr('less'), ...[0.28, 0.5, 0.74, 1].map((t) => h('i', { style: 'background:' + mixHex(PALETTE.win, ink, t) })), tr('more'));
}

function overviewEl(book, P) {
  const cells = scoreGrid(P);
  return h('div', { class: 'tabpane' }, stagger([h('div', { class: 'hrow' }, usageHeat(book, P)), legendEl(P.ink), h('dl', { class: 'two' }, cells.map(([k, v, roll, note]) => h('div', null, h('dt', null, k), h('dd', null, roll ? R(v) : v, note ? h('small', null, note) : null)))), ...peakEl(P)]));
}

// 最拼的一周 · 最拼的一个月：一行小字，窄屏折成两行
function peakEl(P) {
  const lines = peakLines(P);
  return lines.length ? [h('p', { class: 'peakwk' }, lines.map((t) => h('span', null, t)))] : [];
}

function sourcesEl(P) {
  const list = P.sources.slice(0, 8);
  const max = Math.max(...list.map((s) => s.share), 1e-9);
  return h(
    'div',
    { class: 'tabpane' },
    stagger([
      h('h3', null, tr('v.sources')),
      h(
        'div',
        { class: 'srcs' },
        list.map((s, k) => h('div', { class: 'r' }, h('span', { class: 'n' }, s.name), h('i', { class: 'track' }, h('b', { style: `--w:${Math.max(1.5, (s.share / max) * 100).toFixed(1)}%;--k:${k};--c:${s.ink}` })), R(Math.round(s.share * 100) + '%', 'pc'), R(tr('u.days', s.days), 'm'), R(s.u ? tr('u.prompts', num(s.u)) : tr('u.replies', num(s.a)), 'm')))
      ),
      h('h3', null, tr('pn.saidHead')),
      h(
        'div',
        { class: 'said-tbl' },
        list.map((s) => {
          const d = s.said || {};
          return h('div', { class: 'r' }, h('span', { class: 'n' }, s.name), R(tr('u.estTokens', num(d.you || 0)), 'm'), h('span', { class: 'ar' }, '→'), d.ratio ? R(tr('u.tokens', num(d.it)), 'm') : h('span', { class: 'm' }, tr('pn.noTok')), d.ratio ? h('b', null, '1 : ' + (d.ratio >= 10 ? Math.round(d.ratio).toLocaleString('en-US') : d.ratio.toFixed(1))) : h('b', null, ''));
        })
      ),
    ])
  );
}

function modelsEl(P) {
  const ms = P.models.slice(0, 5);
  const rest = P.models.slice(5);
  const series = rest.length ? [...ms, { name: tr('other'), ink: '#9a9288', m: rest.reduce((acc, m) => acc.map((v, i) => v + m.m[i]), new Array(12).fill(0)), share: rest.reduce((x, m) => x + m.share, 0), inTok: 0, out: 0, a: rest.reduce((x, m) => x + m.a, 0) }] : ms;
  if (!series.length) return h('div', { class: 'tabpane' }, h('p', { class: 'fun' }, tr('noModels')));
  const totals = Array.from({ length: 12 }, (_, i) => series.reduce((x, s) => x + s.m[i], 0));
  const max = Math.max(1, ...totals);
  return h(
    'div',
    { class: 'tabpane' },
    stagger([
      h('h3', null, tr('pn.monthly')),
      h(
        'div',
        { class: 'chart' },
        totals.map((tot, m) => h('div', { class: 'col', style: `--k:${m}` }, h('div', { class: 'stackv', style: `height:${((tot / max) * 100).toFixed(1)}%` }, series.map((s) => (s.m[m] ? h('i', { style: `flex:${s.m[m]};background:${s.ink}`, title: s.name }) : null))), h('span', null, String(m + 1))))
      ),
      h(
        'div',
        { class: 'mlist' },
        series.map((s) => h('div', { class: 'r' }, h('i', { style: 'background:' + s.ink }), h('span', { class: 'n' }, s.name), R(Math.max(1, Math.round(s.share * 100)) + '%', 'pc'), s.inTok || s.out ? h('span', { class: 'm' }, tr('pn.inTok') + ' ', R(num(s.inTok)), ' · ' + tr('pn.outTok') + ' ', R(num(s.out))) : h('span', { class: 'm' }, R(tr('u.replies', num(s.a))))))
      ),
    ])
  );
}

function saidEl(P) {
  const parts = saidParts(P);
  if (!parts.length) return null;
  return h(
    'div',
    { class: 'said' },
    parts.map((p) => {
      const b = saidBig(p);
      return h('div', { class: p.hi ? 'hi' : '' }, h('span', { class: 'k' }, p.k), h('strong', null, R(b.big)), h('small', null, b.small));
    })
  );
}

function usageEl(book) {
  const P = panelData(report, book);
  const pane = h('div', { class: 'panebox' });
  const tabs = h(
    'div',
    { class: 'ptabs', role: 'tablist' },
    tr('pn.tabs').map((name, i) =>
      h(
        'button',
        {
          role: 'tab',
          class: i === cur.tab ? 'on' : '',
          onclick: (e) => {
            if (cur.tab === i) return;
            cur.tab = i;
            [...e.currentTarget.parentNode.children].forEach((b, k) => b.classList.toggle('on', k === i));
            swap(pane, () => (i === 0 ? overviewEl(book, P) : i === 1 ? sourcesEl(P) : modelsEl(P)));
          },
        },
        name
      )
    )
  );
  pane.append(cur.tab === 0 ? overviewEl(book, P) : cur.tab === 1 ? sourcesEl(P) : modelsEl(P));
  const hero = heroOf(P);
  // 抬头下面一个主角数字（你发了多少条消息），右边是年度称号和判词
  const heroEl = h(
    'div',
    { class: 'hero' },
    h('div', { class: 'hn' }, h('span', { class: 'k' }, hero.kick), h('strong', null, R(hero.big), h('small', null, hero.unit))),
    P.title ? h('div', { class: 'ht' }, h('span', { class: 'ttl' }, P.title), P.quip ? h('p', { class: 'q' }, P.quip) : null) : null
  );
  return h('section', { class: 'pv usage' }, stagger([h('div', { class: 'phead' }, h('div', null, h('h1', null, tr('app') + ' ' + P.year), h('p', null, P.sub))), heroEl, tabs, pane, saidEl(P), P.fun ? h('p', { class: 'fun' }, R(P.fun)) : null, acts(book, 'minimal')]));
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea')) return;
  if (cur.style === 'detailed' && albumNow) {
    if (albumNow.key && albumNow.key(e.key)) return e.preventDefault();
    if (['ArrowRight', 'ArrowDown', ' ', 'Enter', 'PageDown'].includes(e.key)) {
      if (e.key === 'Enter' && e.target.closest && e.target.closest('button')) return;
      e.preventDefault();
      albumNow.flip(1);
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
      e.preventDefault();
      albumNow.flip(-1);
    }
  } else if (cur.style === 'minimal' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    const btns = [...document.querySelectorAll('.ptabs button')];
    if (btns.length) btns[(cur.tab + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length].click();
  }
});

// ---------- 读取进度：网页先开，进度条按「已读字节 ÷ 总字节」走 ----------
const bytesText = (n) => (n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(1) + ' GB' : n >= 1024 ** 2 ? Math.round(n / 1024 ** 2) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
function loadingEl() {
  const bar = h('i');
  const pctEl = h('span', { class: 'lpct' }, '0%');
  const note = h('p', { class: 'lbytes' }, tr('w.loadingFind'));
  const el = h('div', { class: 'loading' }, h('h1', null, tr('w.loading')), h('div', { class: 'lbar' }, bar), h('div', { class: 'lrow' }, note, pctEl), h('p', { class: 'lsafe' }, tr('w.safe')));
  $app.replaceChildren(el);
  return { bar, pctEl, note, shown: 0 };
}
function setLoading(ui, g) {
  const f = g.total ? Math.min(1, g.read / g.total) : 0;
  ui.shown = Math.max(ui.shown, f); // 只往前走
  ui.bar.style.width = (ui.shown * 100).toFixed(1) + '%';
  ui.pctEl.textContent = Math.floor(ui.shown * 100) + '%';
  ui.note.textContent = !g.total ? tr('w.loadingFind') : f >= 1 ? tr('w.loadingSum') : tr('w.loadingBytes', bytesText(g.read), bytesText(g.total));
}
async function waitReady() {
  let ui = null;
  for (;;) {
    let g;
    try {
      g = await (await fetch('/api/progress', { cache: 'no-store' })).json();
    } catch {
      return; // 老版本的服务没有进度：直接取报告
    }
    if (g.ready) {
      if (ui) setLoading(ui, { ...g, read: g.total });
      return;
    }
    if (!ui) ui = loadingEl();
    setLoading(ui, g);
    await new Promise((r) => setTimeout(r, 150));
  }
}

// ---------- 启动 ----------
async function main() {
  // 语言：网址里的 ?lang= 优先，然后是页面指定的（在线演示站中英各一页），再是上次选的，最后看浏览器
  const q = /[?&]lang=(zh|en)/.exec(location.search);
  let saved = null;
  try {
    saved = localStorage.getItem('nianlun-lang');
  } catch {}
  const lang = (q && q[1]) || window.__LANG__ || saved || (/^zh/i.test(navigator.language || '') ? 'zh' : 'en');
  if (!window.__REPORT__ && !window.__REPORTS__) await waitReady();
  try {
    report = (window.__REPORTS__ && window.__REPORTS__[lang]) || window.__REPORT__ || (await (await fetch('/api/report?lang=' + lang)).json());
  } catch {
    $app.replaceChildren(h('div', { class: 'empty' }, h('h1', null, tr('w.noServer')), h('p', null, tr('w.noServerHint', PRODUCT.bin))));
    return;
  }
  useLang(report, lang);
  if (report.home) setHome(report.home);
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  document.title = tr('app') + ' · ' + report.year;
  if (!report.books.length) {
    $app.replaceChildren(h('div', { class: 'empty' }, h('h1', null, tr('w.none', report.year)), h('p', null, tr('w.noneHint', report.year, PRODUCT.bin))));
    return;
  }
  const m = /^#\/([\w-]+)(?:\/(\w+))?(?:\/(\d+))?/.exec(location.hash);
  if (m && m[3]) cur.page = Math.max(0, +m[3] - 1);
  cur.book = (m && bookOf(m[1])) || shelf()[0];
  // 旧网址里的 album / usage 等名字也认
  cur.style = normStyle((m && m[2]) || window.__STYLE__) || 'detailed';
  render();
}

main();
