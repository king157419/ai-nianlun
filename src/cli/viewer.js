// 翻页界面。nianlun（默认）只有一屏成绩单；nianlun story 是逐页的完整版，一条直线翻到底：
//   封面 → 猜一猜 → 口头禅 → 各家与模型 → 花费 → 最忙的一天 → 那一夜 → 项目工地 → 命令回放
//   → 你说的和它回的 → 花絮 → 砸得最狠的文件 → 称号揭晓（揭晓完再按一下列出点亮的别的称号）→ 片尾（最后一行写怎么出分享图）
// Enter / 空格 / → / 鼠标左键 下一页，← / 退格 上一页，P 存这一页，W 网页版，Q / Esc 退出；最后一页 Enter 生成分享图。
// 底栏只写「回车 下一页」，完整的按键说明只在第一页写一次。80×24 的小窗口每页都放得下。--style 只决定生成哪种分享图。
// 按键怎么解释在 keys.js（纯函数，有测试），这里只管画和接线。
//
// 节奏：成绩单进场约 2.8 秒——一行行由暗到亮淡入、数字带缓动滚到最终值、热力图按周从左往右铺开；
// 翻页约 0.2 秒的轻淡入。动画放着时按任意键只是跳过动画，不算翻页。
import { tr } from '../core/i18n.js';
import { normStyle, STYLE_IDS, styleName } from '../core/panel.js';
import { decide, ENTER_SEQ, LEAVE_SEQ, parseKeys } from './keys.js';
import { otherTitles } from '../core/reveal.js';
import { paint, renderCard, revealMs, rowWidth, themeOf } from './render.js';
import { easeInOut, minimalRows as scoreRows } from './styles.js';
import { clipWidth, strWidth } from './term.js';

export const CARD_MS = 2800; // 成绩单进场
export const CARD_ENTER_MS = 1100; // 直接从卡片开始时，卡片进场
export const TURN_MS = 200; // 翻页：轻一点
// 几页有自己的揭晓动画：大数字滚动（不挡翻页，连按照样往后翻）、称号揭晓、片尾字幕上滚、猜一猜翻牌（这三种按任意键跳过）
// 称号揭晓的时长按称号有几个字算（revealMs），这里的 title 只是没有卡片时的兜底
export const FX_MS = { roll: 900, title: 5200, credits: 4200, guess: 1300 };
export const fxMsOf = (page) => (page.fx === 'title' && page.card ? revealMs([...String(page.card.big)].length) : FX_MS[page.fx]);
export const CARD_IW = 62; // 卡片内容的宽度
const FRAME_MS = 16;

const row = (segs, extra = {}) => ({ segs, ...extra });
const blank = () => row([]);
export { styleName };

// 一共有哪几页。nianlun 只有第 0 页（成绩单）；nianlun story 从封面开始，没有成绩单（成绩单上写着称号和最晚收工，会剧透）。
// brief：默认那一屏（nianlun），只有成绩单这一页，底下是去网页版的出口。
// 称号揭晓那页带 more：揭晓完再按一下，先列出「你还点亮了这几个」，再按才翻到片尾（没有别的称号就直接翻）。
export function buildPages(report, book, brief = false) {
  if (brief) return [{ id: 'score', kicker: tr('v.score') }];
  const pages = [];
  for (const card of book.cards) {
    const p = { id: 'card', card, kicker: card.kicker, fx: card.roll ? 'roll' : card.id === 'title' || card.id === 'credits' ? card.id : null };
    if (card.id === 'title' && otherTitles(card).length) p.more = false;
    pages.push(p);
    // 开场猜一猜：紧跟在封面后面
    if (card.id === 'cover' && book.guess) pages.push({ id: 'card', card: book.guess, kicker: book.guess.kicker, guess: true, pick: null });
  }
  return pages;
}

export function shareName(report, book, style, ext = 'svg') {
  const st = normStyle(style) || 'minimal';
  return tr('v.fileBase') + '-' + report.year + (book.id === 'all' ? '' : '-' + book.id) + (st === 'minimal' ? '' : '-' + st) + '.' + ext;
}

// 片尾最后一行：怎么出分享图、存这一页、去网页版；生成之后换成文件在哪
function endRows(fine, shared) {
  if (!shared) return [blank(), row([{ t: tr('cr.end'), fg: 'mute' }])];
  if (shared.error) return [blank(), row([{ t: shared.error, fg: 'ink', bold: true }])];
  const rows = [blank(), row([{ t: fine ? '✓ ' : 'v ', fg: 'ink', bold: true }, { t: clipWidth(shared.png || shared.file, 70) }])];
  if (shared.imgCopied) rows.push(row([{ t: '  ' + tr('v.imgCopied'), fg: 'mute' }]));
  else if (shared.copied) rows.push(row([{ t: '  ' + tr('v.copied'), fg: 'mute' }]));
  return rows;
}

// 卡片页、分享页都是同一种排法（不跟风格变）：一行小标题，下面是内容
function framed(page, body, fine) {
  return [row([{ t: fine ? '── ' : '-- ', fg: 'ink' }, { t: page.kicker, fg: 'sub', bold: true }]), blank(), ...body];
}

// 某一页、某个风格、动画进度 t 时的画面（一行行带样式的片段）
export function pageRows(pages, k, style, report, book, ctx) {
  const page = pages[k];
  const t = ctx.t == null ? 1 : ctx.t;
  const bg = ctx.bg;
  if (page.id === 'score') return scoreRows(report, book, { fine: ctx.fine, color: ctx.color, bg, t, go: ctx.brief ? 'enter' : null });
  let body;
  if (page.id === 'card') {
    const iw = page.wide ? Math.min(76, (ctx.cols || 80) - 4) : Math.min(CARD_IW, (ctx.cols || 80) - 8);
    const ft = ctx.fx ? t : 1; // 揭晓动画的进度
    const opt = (compact) => ({ iw, fine: ctx.fine, color: ctx.color, bg, compact, index: k, total: pages.length, t: ft, pick: page.pick, more: page.more !== false });
    body = renderCard(page.card, book, report, opt(false));
    const last = k === pages.length - 1;
    const tail = last ? endRows(ctx.fine, ctx.shared) : [];
    if (ctx.rows && body.length + tail.length + 8 > ctx.rows) body = renderCard(page.card, book, report, opt(true));
    body = body.slice(2).concat(tail); // 卡片自带的小标题换成外框的；最后一页底下写怎么出分享图
    // 片尾字幕：整段从底下慢慢升上来（小标题不动）
    if (page.fx === 'credits' && ft < 1) body = [...Array(Math.round((1 - easeInOut(ft)) * Math.max(4, (ctx.rows || 24) - 4)))].map(blank).concat(body);
  } else body = [];
  return framed(page, body, ctx.fine);
}

// 底栏：常驻一行，左边写怎么操作，右边写第几页
// 逐页版只写「回车 下一页」（最后一页「回车 生成分享图」，称号揭晓完「回车 还点亮了哪些」）；完整按键说明只在第一页写一次。
// 默认那一屏（brief）只有「Enter 在浏览器里看完整版 · Q 退出」，不写页码
export function footerText(st, pagesLen, cols, scrollable, brief = false, o = {}) {
  const last = st.page >= pagesLen - 1;
  const pg = brief ? '' : st.page + 1 + '/' + pagesLen;
  const room = cols - strWidth(pg) - 6;
  if (st.msg) return { parts: [[st.msg, 'msg']], pg };
  if (brief) return { parts: [['Enter', ' ' + tr('v.webLine')], ['Q', ' ' + tr('v.k.quit')]], pg };
  const ret = tr('v.k.enter');
  const scroll = scrollable ? [['↑↓', ' ' + tr('v.k.scroll')]] : [];
  if (st.page > 0) return { parts: [[ret, ' ' + (last ? tr('v.k.share') : o.more ? tr('v.k.more') : tr('v.k.next'))], ...scroll], pg };
  const enter = [ret, ' ' + tr('v.k.next')];
  const save = ['P', ' ' + tr('v.k.save')];
  const tries = [
    [enter, ['←', ' ' + tr('v.k.prev')], ...scroll, save, ['W', ' ' + tr('v.k.web')], ['Q', ' ' + tr('v.k.quit')]],
    [enter, ['←', ' ' + tr('v.k.prev')], save, ['W', ' ' + tr('v.k.web')], ['Q', ' ' + tr('v.k.quit')]],
    [enter, ['←', ' ' + tr('v.k.prevShort')], save, ['W', ' ' + tr('v.k.webShort')], ['Q', ' ' + tr('v.k.quit')]],
    [enter, save, ['W', ' ' + tr('v.k.webShort')], ['Q', ' ' + tr('v.k.quit')]],
    [enter, ['W', ' ' + tr('v.k.webShort')], ['Q', ' ' + tr('v.k.quit')]],
    [enter, ['Q', ' ' + tr('v.k.quit')]],
  ];
  const width = (t) => t.reduce((x, [k, v]) => x + strWidth(k + v), 0) + (t.length - 1) * 3;
  const pick = tries.find((t) => width(t) <= room) || tries[tries.length - 1];
  return { parts: pick, pg };
}

// 进场时第 i 行（共 n 行）在进度 p 时亮到几成：一行行往下依次淡入，最后一行在 p≈0.62 时开始
export function rowFade(i, n, p) {
  const start = (i / Math.max(1, n)) * 0.55;
  return easeInOut(Math.max(0, Math.min(1, (p - start) / 0.2)));
}

export async function runViewer(report, book, o, pen, fine, hooks = {}) {
  const out = process.stdout;
  const input = process.stdin;
  const brief = !!hooks.brief;
  const pages = buildPages(report, book, brief);
  const bg = hooks.bg || null;
  const st = { page: 0, style: Math.max(0, STYLE_IDS.indexOf(normStyle(o.style) || 'minimal')), scroll: 0, busy: false, token: 0, msg: '', msgTimer: null, shared: null, done: false };
  const theme = themeOf(book, false, bg);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const size = () => ({ cols: out.columns || 80, lines: out.rows || 24 });
  const at = (y, x) => `\x1b[${y + 1};${x + 1}H`;
  let cache = null; // 当前页最终画面的宽高，动画过程中位置不跳

  // 卡片页的版心宽度：左边线和成绩单的左边线对齐（上下按每页自己的高度居中）
  let frame = null;
  const frameOf = (g) => {
    const key = g.cols + ':' + g.lines;
    if (!frame || frame.key !== key) {
      const ctx = { fine, color: pen.color, bg, cols: g.cols, rows: g.lines, shared: null, brief };
      const scoreW = pages[0].id === 'score' ? Math.max(...pageRows(pages, 0, STYLE_IDS[st.style], report, book, ctx).map(rowWidth)) : 0;
      let w = 0;
      for (let k = 0; k < pages.length; k++) if (!pages[k].wide && pages[k].id !== 'score') w = Math.max(w, ...pageRows(pages, k, STYLE_IDS[st.style], report, book, ctx).map(rowWidth));
      // 卡片比成绩单宽，就按卡片自己居中
      const box = scoreW >= w ? scoreW : Math.max(w, CARD_IW);
      frame = { key, w: box };
    }
    return frame;
  };
  const finalRows = (g) => {
    const key = st.page + ':' + g.cols + ':' + g.lines + ':' + (st.shared ? 1 : 0) + ':' + pages[st.page].pick + ':' + pages[st.page].more;
    if (!cache || cache.key !== key) {
      const rows = pageRows(pages, st.page, STYLE_IDS[st.style], report, book, { fine, color: pen.color, bg, cols: g.cols, rows: g.lines, shared: st.shared, brief });
      const w = Math.max(...rows.map(rowWidth));
      if (pages[st.page].id === 'score') cache = { key, h: rows.length, w, boxH: rows.length, boxW: w };
      else {
        const f = frameOf(g);
        cache = { key, h: rows.length, w, boxH: rows.length, boxW: Math.max(w, f.w) };
      }
    }
    return cache;
  };

  // p：动画进度 0→1；kind：'enter' 进场（逐行淡入、数字滚动、热力图铺开）或 'turn' 翻页（整页轻淡入）
  function draw(p = 1, kind = 'turn') {
    const g = size();
    if (g.cols < 40 || g.lines < 10) {
      out.write('\x1b[2J' + at(0, 0) + tr('v.tooSmall'));
      return;
    }
    const style = STYLE_IDS[st.style];
    const fin = finalRows(g);
    const t = kind === 'enter' || kind === 'fx' ? p : 1;
    const rows = pageRows(pages, st.page, style, report, book, { fine, color: pen.color, bg, t, fx: kind === 'fx', cols: g.cols, rows: g.lines, shared: st.shared, brief });
    const avail = g.lines - 3; // 上面空一行，底栏和它上面空一行
    const scrollable = fin.h > avail;
    st.scroll = scrollable ? Math.max(0, Math.min(st.scroll, fin.h - avail)) : 0;
    // 整块上下居中：高窗口里不挤在上面、下面空一大片
    const top = scrollable ? 1 : 1 + Math.max(0, Math.floor((avail - Math.min(avail, fin.boxH)) / 2));
    const left = Math.max(1, Math.min(Math.floor((g.cols - fin.boxW) / 2), g.cols - 1 - fin.w));
    let s = '\x1b[?2026h';
    for (let y = 0; y < g.lines - 1; y++) {
      s += at(y, 0) + '\x1b[0m\x1b[2K';
      const i = y - top + st.scroll;
      if (i < 0 || i >= rows.length || y - top >= avail) continue;
      let fade = p >= 1 ? 1 : kind === 'enter' ? rowFade(i, fin.h, p) : kind === 'fx' ? (st.fxFade ? 0.25 + 0.75 * easeInOut(Math.min(1, (p * st.fxMs) / TURN_MS)) : 1) : 0.25 + 0.75 * easeInOut(p);
      if (rows[i].fade != null) fade = Math.min(fade, easeInOut(rows[i].fade)); // 称号揭晓：判词、证据各自慢慢浮出来
      if (fade <= 0.02) continue;
      s += at(y, left + (rows[i].indent || 0)) + paint(rows[i], theme, pen, fade) + pen.reset;
    }
    const f = footerText(st, pages.length, g.cols, scrollable, brief, { more: pages[st.page].more === false });
    let left2 = '  ';
    let plain = '  ';
    f.parts.forEach(([k, v], i) => {
      if (v === 'msg') {
        left2 += pen.bold + k + pen.reset;
        plain += k;
        return;
      }
      left2 += (i ? pen.dim + ' · ' + pen.reset : '') + pen.bold + k + pen.reset + pen.dim + v + pen.reset;
      plain += (i ? ' · ' : '') + k + v;
    });
    const more = scrollable ? (st.scroll > 0 ? '↑' : '') + (st.scroll < fin.h - avail ? '↓' : '') + ' ' : '';
    s += at(g.lines - 1, 0) + '\x1b[0m\x1b[2K' + left2 + ' '.repeat(Math.max(1, g.cols - strWidth(plain) - strWidth(more + f.pg) - 2)) + pen.dim + more + f.pg + pen.reset;
    out.write(s + '\x1b[?2026l');
  }

  async function play(kind) {
    const my = ++st.token;
    const dur = kind === 'fx' ? st.fxMs : kind === 'enter' ? (pages[st.page].id === 'score' ? CARD_MS : CARD_ENTER_MS) : TURN_MS;
    if (!pen.color) {
      // 不上色时不放动画，直接出最终画面
      st.busy = false;
      return draw(1);
    }
    st.busy = kind !== 'fx' || st.fxBlock;
    const t0 = Date.now();
    for (;;) {
      if (my !== st.token || st.done) return;
      const p = Math.min(1, (Date.now() - t0) / dur);
      draw(p, kind);
      if (p >= 1) break;
      await sleep(FRAME_MS);
    }
    if (my === st.token) st.busy = false;
  }

  // 翻到一页：有自己揭晓动画的放它的，别的轻淡入。back：从后面一页退回来（称号页直接摊开，不再揭晓一遍）
  function enterPage(back = false) {
    const pg = pages[st.page];
    const fx = pg.fx;
    if (fx === 'title' && pg.more != null) pg.more = back;
    if (!fx || (back && fx !== 'roll')) return play('turn');
    st.fxMs = fxMsOf(pg);
    st.fxBlock = fx !== 'roll';
    st.fxFade = true;
    return play('fx');
  }

  function skip() {
    st.token++;
    st.busy = false;
    draw(1);
  }

  function flash(msg, ms = 1800) {
    st.msg = msg;
    clearTimeout(st.msgTimer);
    st.msgTimer = setTimeout(() => {
      if (st.msg === msg) {
        st.msg = '';
        if (!st.busy && !st.done) draw(1);
      }
    }, ms);
  }

  let quit;
  const done = new Promise((r) => (quit = r));
  let restored = false;
  const leave = () => {
    if (restored) return;
    restored = true;
    st.done = true;
    clearTimeout(st.msgTimer);
    try {
      out.write(LEAVE_SEQ);
    } catch {}
    try {
      input.setRawMode(false);
    } catch {}
    input.pause();
  };
  const onCrash = (e) => {
    leave();
    console.error(e && e.stack ? e.stack : e);
    process.exit(1);
  };
  const onSignal = () => {
    leave();
    process.exit(130);
  };
  process.on('exit', leave);
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, onSignal);

  function handle(key) {
    if (st.done) return;
    const a = decide(key, { page: st.page, total: pages.length, busy: st.busy, brief, guess: !!(pages[st.page].guess && pages[st.page].pick == null) });
    if (!a) return;
    if (a.type === 'quit') {
      st.done = true;
      return quit();
    }
    if (a.type === 'skip') return skip();
    if (a.type === 'page') {
      // 称号揭晓完：这一下先列出「你还点亮了这几个」，再按一下才翻页
      if (a.to === st.page + 1 && pages[st.page].more === false) {
        pages[st.page].more = true;
        return play('turn');
      }
      const back = a.to < st.page;
      st.page = a.to;
      st.scroll = 0;
      return enterPage(back);
    }
    if (a.type === 'guess') {
      // 选了一个：三张牌依次翻开
      pages[st.page].pick = a.pick;
      st.fxMs = FX_MS.guess;
      st.fxBlock = true;
      st.fxFade = false;
      return play('fx');
    }
    if (a.type === 'save') {
      if (!hooks.savePage) return;
      flash(tr('v.saving'), 8000);
      draw(1);
      Promise.resolve()
        .then(() => hooks.savePage(pages[st.page]))
        .then((r) => flash(tr('v.savedPage', (r.png || r.file).split(/[\\/]/).pop()), 4500))
        .catch(() => flash(tr('v.cantWrite'), 4500))
        .then(() => !st.done && !st.busy && draw(1));
      return;
    }
    if (a.type === 'share') {
      flash(tr('v.making'), 8000);
      draw(1);
      Promise.resolve()
        .then(() => hooks.share(STYLE_IDS[st.style]))
        .then((r) => {
          st.shared = { file: r.file, png: r.png, copied: r.copied, imgCopied: r.imgCopied };
          flash(tr('v.wroteFlash', (r.png || r.file).split(/[\\/]/).pop()) + (r.imgCopied ? tr('v.imgCopiedTail') : r.copied ? tr('v.copiedTail') : ''), 4500);
        })
        .catch(() => {
          st.shared = { error: tr('v.cantWrite') };
        })
        .then(() => !st.done && draw(1));
      return;
    }
    if (a.type === 'scroll') {
      st.scroll += a.by;
      return draw(1);
    }
    if (a.type === 'web' && brief) {
      // 默认那一屏：退出终端界面，交给外面去开网页版（服务一直开着，直到 Ctrl+C）
      st.done = true;
      st.web = true;
      return quit();
    }
    if (a.type === 'web') {
      flash(tr('v.openingWeb'), 4000);
      draw(1);
      Promise.resolve(hooks.web && hooks.web(STYLE_IDS[st.style]))
        .then((url) => url && flash(tr('v.webAt', url), 5000))
        .catch(() => flash(tr('v.webFail'), 5000))
        .then(() => !st.busy && !st.done && draw(1));
      return;
    }
    if (a.type === 'hint') {
      flash(a.msg === 'brief' ? tr('go.keys') : tr('v.hint.' + (a.msg === 'last' || a.msg === 'first' ? a.msg : 'keys')), 2600);
      return draw(1);
    }
  }

  out.write(ENTER_SEQ);
  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');
  const onData = (d) => {
    for (const key of parseKeys(d)) handle(key);
  };
  const onResize = () => {
    cache = null;
    frame = null;
    if (!st.busy) draw(1);
  };
  input.on('data', onData);
  out.on('resize', onResize);
  if (brief) play('enter');
  else enterPage();
  await done;
  leave();
  input.removeListener('data', onData);
  out.removeListener('resize', onResize);
  process.removeListener('exit', leave);
  process.removeListener('uncaughtException', onCrash);
  process.removeListener('unhandledRejection', onCrash);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.removeListener(sig, onSignal);
  return { style: STYLE_IDS[st.style], page: st.page, web: !!st.web };
}
