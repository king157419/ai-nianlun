// 画册：网页版的默认风格。一页一个大数字或一个名字，配一句短话和一张从数据里长出来的图。
// 页序和终端一样（见 src/core/story.js 的 PAGE_ORDER），片尾后面多一页分享卡。
// 翻页时旧页先成组退场，新页再成组进场；点右边往后翻、点左边往前翻，方向键、滑动都行。

import { h, rich, rollIn } from './dom.js';
import { monthName, num } from '../src/core/fmt.js';
import { tr } from '../src/core/i18n.js';
import { panelData } from '../src/core/panel.js';
import { otherTitles, REVEAL } from '../src/core/reveal.js';
import { AL, bandParts, knitHalves, serifWidth, shadesOf, toneOf, versusField, weaveSVG } from '../src/core/album.js';

const pad2 = (n) => String(n).padStart(2, '0');
const ROLL = ['cost'];

// 封面（带着封面卡片的数）→ 猜一猜 → 其余各页 → 分享卡
export function albumPages(book) {
  const cover = book.cards.find((c) => c.id === 'cover');
  return [{ id: 'cover', card: cover }, ...(book.guess ? [{ id: 'guess', card: book.guess }] : []), ...book.cards.filter((c) => c.id !== 'cover').map((c) => ({ id: c.id, card: c })), { id: 'share' }];
}

// ---------- 大字：按字数和栏宽算字号，长的英文名字允许折成两行 ----------
function bigSize(s, max, room = 88) {
  const words = String(s).split(/\s+/);
  const total = serifWidth(s);
  // 短的（如「npm test」）排一行；长的英文名字才折成两行
  const units = words.length > 1 && total > 9 ? Math.max(Math.max(...words.map(serifWidth)), total / 2.1) : total;
  return `font-size:min(${max}px, ${(room / Math.max(1, units)).toFixed(2)}cqw)`;
}

function bigEl(card) {
  if (card.kind === 'name') return h('h2', { class: 'big name', style: bigSize(card.big, card.id === 'catch' ? 260 : 168) }, card.big);
  const text = card.big + (card.unit ? ' ' + card.unit : '');
  const roll = card.roll || ROLL.includes(card.id);
  return h('h2', { class: 'big num', style: bigSize(text.replace(/\s/g, ''), 220, 90) }, roll ? h('span', { class: 'roll', 'data-v': card.big }, card.big) : card.big, card.unit ? h('small', null, card.unit) : null);
}

// ---------- 几样排版部件 ----------
function band(parts) {
  return h(
    'div',
    { class: 'bandbox' },
    h('div', { class: 'band' }, parts.map((p, k) => h('i', { style: `flex:${Math.max(0.004, p.share)};background:${p.tone};--k:${k}` }))),
    h('ul', { class: 'legend' }, parts.map((p) => h('li', null, h('i', { style: 'background:' + p.tone }), h('span', { class: 't' }, p.label), h('span', { class: 'v' }, p.text || Math.round(p.share * 100) + '%'))))
  );
}

function toc(rows) {
  return h(
    'ol',
    { class: 'toc' },
    rows.map((r, k) => h('li', { style: '--k:' + k }, h('span', { class: 'n' }, pad2(k + 1)), h('span', { class: 't' }, r.label, r.note ? h('small', null, r.note) : null), h('i', { class: 'lead' }), h('span', { class: 'v' }, r.text)))
  );
}

function ledger(rows, toneFor) {
  const max = Math.max(1e-9, ...rows.map((r) => r.value));
  return h(
    'div',
    { class: 'ledger' },
    rows.map((r, k) => h('div', { class: 'r', style: '--k:' + k }, h('span', { class: 't' }, r.label), h('span', { class: 'bar' }, h('i', { style: `--w:${Math.max(1.5, (r.value / max) * 100).toFixed(1)}%;background:${toneFor(r, k)}` })), h('span', { class: 'v' }, r.text)))
  );
}

function table(rows) {
  return h(
    'dl',
    { class: 'colophon' },
    rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, rich(String(v), 'em'))))
  );
}

function specs(items) {
  return h('dl', { class: 'specs' }, items.map((it) => h('div', null, h('dd', null, it.v), h('dt', null, it.k))));
}

// 时刻标签放在 at（0–1）处：太靠左就左对齐、太靠右就右对齐，否则居中
const edgeShift = (at) => (at < 0.15 ? ';transform:none' : at > 0.8 ? ';transform:translateX(-100%)' : '');

function axis(labels) {
  // 贴着右边的那个标签往左收，不冲出图外
  return h('div', { class: 'axis' }, labels.map(([t, at]) => h('span', { style: `left:${(at * 100).toFixed(2)}%` + (at > 0.97 ? ';transform:translateX(-100%)' : '') }, t)));
}

// ---------- 0.1.6 的新页 ----------
// 「正」字计数：五笔一组，一笔一次；太多了一笔算几次
function tallyEl(n, tone) {
  const per = n > 350 ? Math.ceil(n / 350) : 1;
  const strokes = Math.ceil(n / per);
  const cols = 15;
  const groups = Math.ceil(strokes / 5);
  const rows = Math.ceil(groups / cols);
  let s = '';
  for (let k = 0; k < groups; k++) {
    const x = (k % cols) * 62;
    const y = Math.floor(k / cols) * 64;
    const m = Math.min(5, strokes - k * 5);
    for (let j = 0; j < Math.min(4, m); j++) s += `<line x1="${x + 6 + j * 11}" y1="${y + 4}" x2="${x + 6 + j * 11}" y2="${y + 44}" stroke="${tone}" stroke-width="3" stroke-linecap="round" opacity="0.8" class="f" style="--k:${k}"/>`;
    if (m === 5) s += `<line x1="${x}" y1="${y + 36}" x2="${x + 46}" y2="${y + 12}" stroke="${tone}" stroke-width="3" stroke-linecap="round" class="f" style="--k:${k + 2}"/>`;
  }
  return h('div', { class: 'tally', html: `<svg viewBox="0 0 ${cols * 62} ${rows * 64}" xmlns="http://www.w3.org/2000/svg">${s}</svg>` }, per > 1 ? h('small', null, tr('sv.tally', per)) : null);
}

// 那一夜：一条细尺子，你说完最后一句（空心圈）到它收工（实心点）那一段涂色
function nightEl(v, tone) {
  const span = Math.max(1, v.to - v.from);
  const fx = (x) => (x - v.from) / span;
  const a = fx(v.lu);
  const b = fx(v.end);
  const W = 1000;
  let s = `<line x1="0" y1="20" x2="${W}" y2="20" stroke="${AL.line}" stroke-width="2"/>`;
  for (let x = Math.ceil(v.from); x <= v.to; x++) s += `<line x1="${(fx(x) * W).toFixed(1)}" y1="13" x2="${(fx(x) * W).toFixed(1)}" y2="27" stroke="${AL.dot}" stroke-width="1.5"/>`;
  s += `<line x1="${(a * W).toFixed(1)}" y1="20" x2="${(b * W).toFixed(1)}" y2="20" stroke="${tone}" stroke-width="8" stroke-linecap="round" class="grow"/>`;
  s += `<circle cx="${(a * W).toFixed(1)}" cy="20" r="9" fill="${AL.paper}" stroke="${tone}" stroke-width="3"/><circle cx="${(b * W).toFixed(1)}" cy="20" r="9" fill="${tone}" class="late"/>`;
  const ticks = [];
  for (let x = Math.ceil(v.from); x <= v.to; x++) ticks.push([String(x % 24), fx(x)]);
  // 它收工写在尺子上面、你说完最后一句写在下面：两句都长，分开放，手机上也不挤
  const lab = (cls, at, text) => h('div', { class: 'nlab ' + cls }, h('span', { style: `left:${(at * 100).toFixed(2)}%` + edgeShift(at) }, text));
  return h('div', { class: 'night' }, lab('end', b, tr('nt.it') + ' ' + v.endText), h('div', { class: 'ns', html: `<svg viewBox="0 0 ${W} 40" xmlns="http://www.w3.org/2000/svg">${s}</svg>` }), axis(ticks), lab('you', a, tr('nt.you') + ' ' + v.luText));
}

// 项目榜：工地方块。头号项目占左边一大块，其余的在右边上下摞起来，面积按忙了几天
function siteEl(rows, tone) {
  const list = rows.slice(0, 5);
  const shades = shadesOf(tone, list.length);
  const ink = (k) => (k < 2 ? '#fbf8f3' : AL.text);
  const lot = (r, k) => h('div', { class: 'lot', style: `flex:${Math.max(0.05, r.value)};background:${shades[k]};color:${ink(k)};--k:${k}` }, h('b', null, r.label), h('span', null, r.text));
  const rest = list.slice(1);
  return h('div', { class: 'site' }, lot(list[0], 0), rest.length ? h('div', { class: 'lots', style: `flex:${rest.reduce((a, r) => a + r.value, 0)}` }, rest.map((r, k) => lot(r, k + 1))) : null);
}

// 命令榜：终端回放。一行一条命令依次打出来，最后一行光标在闪
function replayEl(cmds) {
  const list = (cmds || []).slice(0, 6);
  return h(
    'div',
    { class: 'replay' },
    h('div', { class: 'rbar' }, h('i'), h('i'), h('i')),
    h('div', { class: 'rbody' }, list.map(([c, n], k) => h('div', { class: 'rl', style: '--k:' + k }, h('span', { class: 'ps' }, '$'), h('span', { class: 'cmd' }, c), h('span', { class: 'n' }, '×' + num(n)))), h('div', { class: 'rl cur', style: '--k:' + list.length }, h('span', { class: 'ps' }, '$'), h('i', { class: 'caret' })))
  );
}

// ---------- 每页的图 ----------
function figure(report, book, card) {
  const S = book.stats;
  const tone = toneOf(book.id, book.ink);
  const toneByInk = new Map(report.books.map((b) => [b.ink, toneOf(b.id, b.ink)]));
  const viz = (t) => card.viz.find((v) => v.type === t);
  const kids = [];
  const fig = (cls, ...k) => h('figure', { class: 'fig ' + cls }, ...k);

  switch (card.id) {
    case 'rank':
    case 'cost': {
      // 各家与模型：各家一条色带，模型一条色带（上面一行小字「模型」）
      for (const bars of card.viz.filter((v) => v.type === 'bars' && v.rows.length)) {
        const rows = bars.rows.map((r) => ({ ...r, tone: r.ink ? toneByInk.get(r.ink) || toneOf('', r.ink) : null }));
        if (card.id !== 'cost') kids.push(bars.head ? h('div', { class: 'bandgrp' }, h('p', { class: 'bhead' }, bars.head), band(bandParts(rows, tone))) : band(bandParts(rows, tone)));
        else {
          const shades = bandParts(rows, tone);
          kids.push(ledger(rows, (r, k) => r.tone || shades[k].tone));
        }
      }
      const facts = viz('facts');
      if (facts) kids.push(table(facts.rows));
      if (card.note) kids.push(h('p', { class: 'fnote' }, card.note));
      if (!kids.length) kids.push(h('div', { class: 'weavebox', html: weaveSVG(report, book, { cls: 'f' }) }));
      return fig('f-' + card.id, ...kids);
    }
    case 'heat': {
      const v = viz('heat');
      const halves = knitHalves(report, book, v ? v.mark : -1);
      kids.push(h('div', { class: 'knit' }, halves.map((hf) => h('div', { class: 'half' }, axis(hf.months.map((m) => [monthName(m.m), m.at])), h('div', { class: 'ks', html: hf.svg })))));
      // 那天在忙什么：项目（或用了哪几家）、当天最长那个会话的起止
      const facts = viz('facts');
      if (facts) kids.push(table(facts.rows));
      return fig('f-heat', ...kids);
    }
    case 'versus': {
      const P = panelData(report, book);
      if (P.said.ratio) {
        const vf = versusField(P.said.ratio, tone);
        kids.push(
          h(
            'div',
            { class: 'vs' },
            h('div', { class: 'one' }, h('i'), h('span', null, tr('al.you') + ' · 1')),
            h('div', { class: 'many' }, h('div', { class: 'vf', html: vf.svg }), h('span', null, tr('al.it') + ' · ' + (P.said.ratio >= 10 ? Math.round(P.said.ratio).toLocaleString('en-US') : P.said.ratio.toFixed(1)) + (vf.per > 1 ? '  —  ' + tr('al.perDot', num(vf.per)) : '')))
          )
        );
      }
      const facts = viz('facts');
      if (facts) kids.push(table(facts.rows.map((r) => [r[0], r[1]])));
      return fig('f-versus', ...kids);
    }
    case 'catch': {
      kids.push(tallyEl(card.n || 0, tone));
      const rn = viz('runners');
      if (rn) kids.push(table(rn.rows.map((r) => [r.label, r.text + '  ' + (r.v || '×' + r.n)])));
      return fig('f-catch', ...kids);
    }
    case 'night': {
      const v = viz('night');
      if (v) kids.push(nightEl(v, tone));
      const facts = viz('facts');
      if (facts) kids.push(table(facts.rows));
      return fig('f-night', ...kids);
    }
    case 'trivia': {
      const v = viz('trivia');
      kids.push(h('ol', { class: 'trivia' }, v.rows.map((t, k) => h('li', { style: '--k:' + k }, rich(t, 'em')))));
      return fig('f-trivia', ...kids);
    }
    case 'projects': {
      const bars = viz('bars');
      if (bars && bars.rows.length) kids.push(siteEl(bars.rows, tone));
      return fig('f-projects', ...kids);
    }
    case 'commands': {
      if (S.cmds && S.cmds.length) kids.push(replayEl(S.cmds));
      else {
        const bars = viz('bars');
        if (bars && bars.rows.length) kids.push(toc(bars.rows));
      }
      return fig('f-commands', ...kids);
    }
    case 'title': {
      kids.push(h('div', { class: 'weavebox slim', html: weaveSVG(report, book, { cls: 'f', h: 120 }) }));
      return fig('f-title', ...kids);
    }
    default: {
      // 项目榜、命令榜，以及以后新加的卡片：按图的种类排
      for (const v of card.viz) {
        if (v.type === 'bars' && v.rows.length) kids.push(toc(v.rows));
        else if (v.type === 'stack' && v.parts.length) kids.push(band(v.parts.map((p) => ({ label: p.label, share: p.share, tone: mixTone(p.ink) }))));
        else if (v.type === 'facts') kids.push(table(v.rows));
        else if (v.type === 'grid') kids.push(specs(v.items));
        else if (v.type === 'heat') return figure(report, book, { ...card, id: 'heat' });
      }
      if (!kids.length) kids.push(h('div', { class: 'weavebox', html: weaveSVG(report, book, { cls: 'f' }) }));
      return fig('f-' + card.id, ...kids);
    }
  }
}

// 卡片里自带的颜色（读代码 / 改代码 / 跑命令）往纸色里收一点，和画册的低饱和一致
const mixTone = (ink) => (ink ? `color-mix(in srgb, ${ink} 78%, ${AL.paper})` : AL.mute);

// 页眉：编号 · 小标题
const folioEl = (idx, kick) => h('div', { class: 'folio', style: '--i:0' }, h('span', { class: 'no' }, pad2(idx + 1)), h('i'), h('span', { class: 'kick' }, kick));

// 开场猜一猜：三张牌，点一张（或按 1 / 2 / 3）就依次翻开，答案那张亮起来，下面写对没对、一共几次
function guessPage(report, book, card, idx) {
  const g = card.guess;
  const result = h('p', { class: 'gres' });
  let done = false;
  const opts = g.options.map((o, i) =>
    h(
      'button',
      { class: 'gopt', style: '--k:' + i, onclick: (e) => (e.stopPropagation(), pick(i)) },
      // 进场动画在外面这层，翻牌在里面这层（同一层上既淡入又翻转，浏览器会把 3D 压平，背面就露出来了）
      h('span', { class: 'gin' }, h('span', { class: 'face front' }, h('i', null, String(i + 1)), h('b', null, o.text)), h('span', { class: 'face back' }, h('b', null, o.text)))
    )
  );
  function pick(i) {
    if (done) return;
    done = true;
    opts.forEach((b, k) => {
      b.style.setProperty('--d', k * 170 + 'ms');
      b.classList.add('flip');
      if (k === g.correct) b.classList.add('ok');
      else if (k === i) b.classList.add('no');
    });
    setTimeout(() => {
      // 一共几次留给下一页（口头禅）去说
      result.replaceChildren(h('b', null, i === g.correct ? tr('gs.right') : tr('gs.wrong', g.text)), ' · ' + tr('gs.next'));
      result.classList.add('on');
    }, 950);
  }
  const sec = h(
    'section',
    { class: 'pg card pg-guess' },
    h('div', { class: 'txt' }, folioEl(idx, card.kicker), h('h2', { class: 'big name', style: '--i:1;' + bigSize(card.big, 150) }, card.big), h('p', { class: 'quip', style: '--i:2' }, card.line), h('p', { class: 'line', style: '--i:2' }, tr('gs.tap'))),
    h('figure', { class: 'fig f-guess', style: '--i:3' }, h('div', { class: 'gopts' }, opts), result)
  );
  sec._key = (k) => (/^[123]$/.test(k) ? (pick(+k - 1), true) : false);
  return sec;
}

// 称号揭晓：「这一年，你是……」停一下（约 1.7 秒），称号一个字一个字慢慢出来（一字 0.3 秒），再缓缓浮出判词、证据和下面的图。
// 揭晓完再点一下（或翻页键）：右边换成「你还点亮了这几个」，点一个就换成你的年度称号（存在这台电脑上）。没点亮的一律不出现。
function titlePage(report, book, card, idx, acts) {
  const chars = [...String(card.big)].map((c) => h('span', { class: 'ch' }, c));
  const big = h('h2', { class: 'big name', style: '--i:2;' + bigSize(card.big, 168) }, chars);
  const fig = figure(report, book, card);
  fig.style.setProperty('--i', 3);
  const others = otherTitles(card);
  const more = others.length
    ? h(
        'figure',
        { class: 'fig f-more' },
        h('p', { class: 'mhead' }, tr('tt.more', others.length)),
        h('div', { class: 'tgrid' }, others.map((r, k) => h('button', { class: 'tchip lit', style: '--k:' + k, title: r.quip, onclick: (e) => (e.stopPropagation(), acts.setTitle && acts.setTitle(book, r.id, r.name)) }, h('b', null, r.name), h('small', null, r.quip)))),
        h('p', { class: 'line hint' }, tr('tt.pick'))
      )
    : null;
  const sec = h(
    'section',
    { class: 'pg card pg-title revealing' },
    h('div', { class: 'txt' }, folioEl(idx, card.kicker), card.lead ? h('p', { class: 'lead', style: '--i:1' }, card.lead) : null, big, card.quip ? h('p', { class: 'quip later' }, card.quip) : null, card.line ? h('p', { class: 'line later l2' }, rich(card.line, 'em')) : null),
    fig
  );
  const timers = [];
  const finish = () => {
    timers.forEach(clearTimeout);
    chars.forEach((c) => c.classList.add('on'));
    sec.classList.remove('revealing');
    sec._busy = false;
  };
  // 再点一下：图换成点亮的别的称号；之后再点才翻页
  const expand = () => {
    sec._step = null;
    fig.replaceWith(more);
    sec.classList.add('expanded');
  };
  if (more) sec._step = expand;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const again = !!(acts.revealed && acts.revealed()); // 刚换了称号：直接回到摊开的样子，不再揭晓一遍
  if (reduce || again) {
    finish();
    if (more && again) expand();
  } else {
    sec._busy = true;
    const R = REVEAL;
    chars.forEach((c, k) => timers.push(setTimeout(() => c.classList.add('on'), R.pause + k * R.per)));
    timers.push(setTimeout(finish, R.pause + chars.length * R.per + R.gap));
  }
  sec._skip = finish;
  return sec;
}

// 片尾字幕：慢慢往上滚；点一下（或按任意键）直接滚完
function creditsPage(report, book, card, idx) {
  const v = card.viz[0];
  const roll = h('div', { class: 'roll-in' }, v.rows.map((r) => h('div', { class: 'cr' }, h('span', { class: 'role' }, r.role), h('span', { class: 'names' }, r.names.join('  ·  ')))), v.egg ? h('p', { class: 'egg' }, v.egg) : null);
  const sec = h(
    'section',
    { class: 'pg card pg-credits' },
    h('div', { class: 'txt' }, folioEl(idx, card.kicker), h('h2', { class: 'big name', style: '--i:1;' + bigSize(card.big, 150) }, card.big), h('p', { class: 'line', style: '--i:2' }, card.line)),
    h('figure', { class: 'fig f-credits', style: '--i:3' }, h('div', { class: 'crawl' }, roll))
  );
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && roll.animate) {
    sec._busy = true;
    const an = roll.animate([{ transform: 'translateY(105%)', opacity: 0.2 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 6200, delay: 500, easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)', fill: 'both' });
    an.onfinish = () => (sec._busy = false);
    sec._skip = () => {
      an.finish();
      sec._busy = false;
    };
  }
  return sec;
}

// ---------- 一页 ----------
function cardPage(report, book, card, idx) {
  const txt = h(
    'div',
    { class: 'txt' },
    // 页眉编号和底栏「几 / 几」用同一套：封面是 01
    h('div', { class: 'folio', style: '--i:0' }, h('span', { class: 'no' }, pad2(idx + 1)), h('i'), h('span', { class: 'kick' }, card.kicker)),
    (() => {
      const b = bigEl(card);
      b.style.setProperty('--i', 1);
      return b;
    })(),
    card.tag ? h('p', { class: 'tag', style: '--i:2' }, card.tag) : null,
    card.quip ? h('p', { class: 'quip', style: '--i:2' }, card.quip) : null,
    card.line ? h('p', { class: 'line', style: '--i:2' }, rich(card.line, 'em')) : null
  );
  const fig = figure(report, book, card);
  fig.style.setProperty('--i', 3);
  return h('section', { class: 'pg card pg-' + card.id }, txt, fig);
}

// 封面：年份、一句不剧透的开场白、全年织纹；下面写出勤和消息、会话、开工天数（各说各的）
function coverPage(report, book, card) {
  const P = panelData(report, book);
  const T = book.stats.totals;
  const grid = card ? card.viz.find((v) => v.type === 'grid') : null;
  const items = [...(T.u ? [{ k: tr('g.prompts'), v: tr('gv.prompts', num(T.u)) }] : []), ...(grid ? grid.items : [])];
  const legend =
    book.id === 'all' && report.books.length > 1
      ? h(
          'ul',
          { class: 'legend inline', style: '--i:4' },
          report.books.map((b) => h('li', null, h('i', { style: 'background:' + toneOf(b.id, b.ink) }), h('span', { class: 't' }, b.name)))
        )
      : null;
  return h(
    'section',
    { class: 'pg card pg-cover' },
    h('div', { class: 'txt' }, h('p', { class: 'kick', style: '--i:0' }, P.sub), h('h1', { class: 'year', style: '--i:1' }, String(report.year)), h('p', { class: 'title', style: '--i:2' }, tr('al.cover')), book.opening ? h('p', { class: 'opening', style: '--i:3' }, rich(book.opening, 'em')) : null, items.length ? h('div', { class: 'cfoot', style: '--i:4' }, specs(items), card && card.line ? h('p', { class: 'attend' }, rich(card.line, 'em')) : null) : null),
    h('figure', { class: 'fig f-cover', style: '--i:3' }, h('div', { class: 'weavebox', html: weaveSVG(report, book, { cls: 'f', h: 200 }) }), axis([0, 3, 6, 9, 11].map((m) => [monthName(m), m === 11 ? 1 : m / 12])), legend)
  );
}

function sharePage(report, book, idx, acts) {
  const img = h('img', { class: 'sharecard', alt: '' });
  acts.preview(book).then((src) => {
    img.src = src;
  });
  return h(
    'section',
    { class: 'pg card pg-share' },
    h(
      'div',
      { class: 'txt' },
      h('div', { class: 'folio', style: '--i:0' }, h('span', { class: 'no' }, pad2(idx + 1)), h('i'), h('span', { class: 'kick' }, tr('al.shareKick'))),
      h('h2', { class: 'big name', style: '--i:1;' + bigSize(tr('al.shareBig'), 96) }, tr('al.shareBig')),
      // 主按钮：复制图片（去微信里直接粘贴）；保存图片次之；文字版是最小的那个
      h('div', { class: 'btns', style: '--i:2' }, h('button', { class: 'main', onclick: () => acts.copyImg(book) }, tr('al.copyImg')), h('button', { onclick: () => acts.save(book) }, tr('al.save')), h('button', { class: 'minor', onclick: () => acts.copy(book) }, tr('al.copy')))
    ),
    h('figure', { class: 'fig f-share', style: '--i:3' }, img)
  );
}

// ---------- 整本画册：翻页、进退场 ----------
export function albumEl(report, book, acts, start = 0, onPage = () => {}) {
  const pages = albumPages(book);
  const total = pages.length;
  const stage = h('div', { class: 'stage' });
  const no = h('span', { class: 'count' });
  const fill = h('i');
  const prev = h('button', { class: 'nav', 'aria-label': tr('al.prev'), onclick: () => flip(-1) }, '←');
  const next = h('button', { class: 'nav', 'aria-label': tr('al.next'), onclick: () => flip(1) }, '→');
  // 存这一页：每页右下角一个不起眼的小按钮，存成一张手机一屏大小的图（不带项目名、文件名和你说过的话）
  const saveBtn = h('button', { class: 'savepg', onclick: () => acts.savePage && acts.savePage(book, pages[st.idx]) }, tr('al.savePage'));
  const root = h('div', { class: 'album', 'data-total': String(total) }, stage, h('footer', { class: 'afoot' }, h('div', { class: 'navs' }, prev, next), h('div', { class: 'aright' }, saveBtn, no)), h('div', { class: 'progress' }, fill));
  root.style.setProperty('--tone', toneOf(book.id, book.ink));
  const st = { idx: -1, cur: null, timer: 0 };

  function make(i) {
    const p = pages[i];
    if (p.id === 'cover') return coverPage(report, book, p.card);
    if (p.id === 'share') return sharePage(report, book, i, acts);
    if (p.id === 'guess') return guessPage(report, book, p.card, i);
    if (p.id === 'title') return titlePage(report, book, p.card, i, acts);
    if (p.id === 'credits') return creditsPage(report, book, p.card, i);
    return cardPage(report, book, p.card, i);
  }

  // 翻页可以打断：上一页还在退场时又点了，就直接收掉它、换上新的一页，点几下就翻几页，一下都不吞
  function show(i) {
    const hurry = !!st.timer;
    clearTimeout(st.timer);
    st.timer = 0;
    stage.querySelectorAll('.pg.out').forEach((e) => e.remove());
    const old = st.cur;
    st.cur = null;
    st.idx = i;
    onPage(i);
    no.textContent = pad2(i + 1) + ' / ' + pad2(total);
    fill.style.width = (((i + 1) / total) * 100).toFixed(2) + '%';
    prev.disabled = i === 0;
    next.disabled = i === total - 1;
    const put = () => {
      st.timer = 0;
      if (!root.isConnected && old) return;
      if (st.idx !== i) return;
      const el = make(i);
      st.cur = el;
      stage.append(el);
      if (touchOnly() && window.scrollY) window.scrollTo(0, 0); // 手机上整页能上下滑：翻到新的一页从顶上看起
      rollIn(el, 1100, 260);
    };
    if (old) {
      old.classList.add('out');
      if (hurry) old.classList.add('fast');
      st.timer = setTimeout(() => {
        old.remove();
        put();
      }, hurry ? 90 : 260);
    } else put();
  }

  function flip(d) {
    // 揭晓动画放着时：点一下、按一下只是跳过动画；称号揭晓完往后翻的第一下先摊开点亮的别的称号
    if (st.cur && st.cur._busy && st.cur._skip) return st.cur._skip();
    if (d > 0 && st.cur && st.cur._step) return st.cur._step();
    const n = st.idx + d;
    if (n < 0 || n >= total) return;
    show(n);
  }

  // 翻页：点屏幕去下一页；左下角的小箭头回上一页。不做左右滑动——手机浏览器自己的「滑动返回」会抢这个手势，一滑就退出页面。
  // 电脑上（有鼠标悬停）点左边三成也回上一页；手机上点哪里都是下一页，上下滑动留给浏览器滚动。
  const touchOnly = () => typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
  stage.addEventListener('click', (e) => {
    if (e.target.closest('button, a, img')) return;
    const r = stage.getBoundingClientRect();
    flip(!touchOnly() && e.clientX < r.left + r.width * 0.3 ? -1 : 1);
  });
  root.flip = flip;
  root.key = (k) => !!(st.cur && st.cur._key && st.cur._key(k));
  setTimeout(() => show(Math.min(Math.max(0, start), total - 1)), 0);
  return root;
}
