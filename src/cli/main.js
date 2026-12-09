// 命令行入口。nianlun 打印成绩单；story 翻页；share 出分享图；web 开网页版。
// 语言按本机来：--lang zh|en 优先，其次 LC_ALL / LC_MESSAGES / LANG，最后看系统区域设置。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BRANDS, brandText, ORDER } from '../core/brands.js';
import { num } from '../core/fmt.js';
import { detectLang, getLang, PRODUCT, setHome, setLang, tr } from '../core/i18n.js';
import { shareText } from '../core/share.js';
import { pageName, pageSVG, titleChoices, withTitle } from '../core/page.js';
import { normStyle, STYLE_IDS, styleName, styledShareSVG } from '../core/panel.js';
import { demoReport } from '../node/demo.js';
import { exportHTML, fontCSS, produce, ROOT } from '../node/engine.js';
import { svgToPng } from '../node/png.js';
import { BundleError, machineOf, makeBundle, readBundle } from '../node/bundle.js';
import { paint, themeOf } from './render.js';
import { easeInOut, exitRows, styleRows } from './styles.js';
import { bytesOf, colorDepth, envBg, fineGlyphs, makePen, padEnd, padStart, queryBg } from './term.js';
import { runViewer, shareName } from './viewer.js';
import { checkMain } from './duizhang.js';

function readPkg() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

// 先单独找一下 --lang，好让参数写错时的提示也用对的语言
export function pickLang(argv, env = process.env) {
  const i = argv.indexOf('--lang');
  const arg = i >= 0 ? argv[i + 1] : null;
  let locale = '';
  try {
    locale = Intl.DateTimeFormat().resolvedOptions().locale || '';
  } catch {}
  return detectLang({ arg, env, locale });
}

const CMDS = new Set(['gui', 'web', 'story', 'share', 'help', 'list', 'export', 'duizhang', 'check']);
export function parseArgs(argv) {
  const o = { cmd: 'card', extra: [], only: null, style: 'minimal', merge: [] };
  const need = (i) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(tr('e.needValue', argv[i]));
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === 'gui' || a === '--gui' || a === 'web' || a === '--web') o.cmd = 'web';
    else if (a === 'story' || a === '--story') o.cmd = 'story';
    else if (a === 'share') o.cmd = 'share';
    else if (a === 'export' || a === '--export') o.cmd = 'export';
    else if (a === 'duizhang' || a === 'check' || a === '对账') o.cmd = 'check';
    else if (a === '--db') o.db = path.resolve(need(i++));
    else if (a === '--merge') {
      // 后面可以跟好几个文件，直到下一个 -- 参数或命令为止
      const start = o.merge.length;
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--') && !CMDS.has(argv[i + 1])) o.merge.push(path.resolve(argv[++i]));
      if (o.merge.length === start) throw new Error(tr('e.mergeNone'));
    }
    else if (a === 'help' || a === '--help' || a === '-h') o.cmd = 'help';
    else if (a === '--version' || a === '-v') o.cmd = 'version';
    else if (a === '--list' || a === 'list') o.cmd = 'list';
    else if (a === '--json') o.json = true;
    else if (a === '--plain') o.plain = true;
    else if (a === '--demo') o.demo = true;
    else if (a === '--full') o.full = true;
    else if (a === '--no-cache') o.cache = false;
    else if (a === '--no-open') o.open = false;
    else if (a === '--no-png') o.png = false;
    else if (a === '--html') {
      o.html = i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    } else if (a === '--year') {
      o.year = +need(i++);
      o.yearSet = true;
    }
    else if (a === '--lang') {
      const l = need(i++).toLowerCase();
      if (!/^(zh|en)/.test(l)) throw new Error(tr('e.lang'));
      o.lang = /^zh/.test(l) ? 'zh' : 'en';
    } else if (a === '--tz' || a === '--zone') o.zone = need(i++);
    else if (a === '--only') o.only = need(i++).split(/[,，\s]+/).filter(Boolean).map((s) => s.toLowerCase());
    else if (a === '--path') o.extra.push(path.resolve(need(i++)));
    else if (a === '--name') o.who = need(i++).slice(0, 12);
    else if (a === '--book') o.book = need(i++).toLowerCase();
    else if (a === '--port') o.port = +need(i++);
    else if (a === '--out') o.out = need(i++);
    else if (a === '--title') o.title = need(i++);
    else if (a === '--style') {
      // 简约 minimal / 详细 detailed；旧名字（usage、album 等）也认
      const st = normStyle(need(i++));
      if (!st) throw new Error(tr('e.style', STYLE_IDS.map((x) => x + ' (' + styleName(x) + ')').join(', ')));
      o.style = st;
      o.webStyle = st;
    } else throw new Error(tr('e.unknownArg', a, PRODUCT.bin));
  }
  if (o.year != null && !(o.year >= 2015 && o.year <= 2100)) throw new Error(tr('e.year'));
  if (o.zone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: o.zone });
    } catch {
      throw new Error(tr('e.zone', o.zone));
    }
  }
  if (o.only) {
    const bad = o.only.filter((id) => !BRANDS[id] || id === 'all');
    if (bad.length) throw new Error(tr('e.only', bad.join(', '), ORDER.join(', ')));
  }
  if (!o.year) {
    const d = new Date();
    o.year = d.getMonth() <= 1 ? d.getFullYear() - 1 : d.getFullYear(); // 一二月份多半是想回头看去年
  }
  return o;
}

// ---------- 读取：逐家列出来，读完一家打一个勾，读完擦掉 ----------
// 进度条按数据量走：已读字节 ÷ 要读的总字节（先扫出各家日志文件的总大小），大文件读得慢时也在匀速走，不按家数跳。
// 慢一点、丝滑一点：整段至少 2.6 秒（读缓存一瞬间就完也一样）；进度条带缓动平滑上涨，但永远不跑到真实进度前面；
// 每一家真读完才打勾，勾一个个依次出现，相邻至少隔 260 毫秒。写的阶段和大小都是真的。
// tap：网页版要的进度（{ found, read, total, ready }），读的过程中一直更新；quiet 时终端不画进度（进度在网页里看）。

// 进度条该停在哪：按字节的真实进度，不超过时间上的缓动；勾还没出完时停在 99%
export function barTarget(read, total, elapsed, allTicked) {
  const real = total > 0 ? Math.min(1, read / total) : 1;
  const t = Math.min(real, easeInOut(Math.min(1, elapsed / MIN_LOAD_MS)));
  return allTicked ? t : Math.min(t, 0.99);
}
export const MIN_LOAD_MS = 2600;
export const TICK_GAP_MS = 260;
async function load(o, pen, fine, tap = null) {
  const err = process.stderr;
  const live = err.isTTY && !o.plain && !(tap && tap.quiet);
  const st = { found: [], done: {}, cached: {}, read: {}, order: [], ticked: [], lastTick: 0, total: 1, real: 0, shown: 0, t0: Date.now(), drawn: 0, produced: false, zone: null, demo: !!o.demo };
  const spin = fine ? '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏' : '-\\|/';
  const ok = pen.fg('#6f8f5a') + (fine ? '✓' : 'v') + pen.reset;
  const nameOf = (f) => (BRANDS[f.id] ? brandText(f.id, getLang()).name : f.name); // 和卡片、分享图同一个叫法
  const draw = () => {
    if (!live) return;
    const now = Date.now();
    const elapsed = now - st.t0;
    // 下一个勾：它真读完了、离上一个勾够久了，才出现
    if (st.order.length > st.ticked.length && now - st.lastTick >= TICK_GAP_MS && elapsed >= 450) {
      st.ticked.push(st.order[st.ticked.length]);
      st.lastTick = now;
    }
    const n = st.found.length;
    const allTicked = st.produced && st.ticked.length >= n;
    const target = barTarget(st.real, 1, elapsed, allTicked);
    st.shown += (target - st.shown) * 0.14;
    if (Math.abs(target - st.shown) < 0.002) st.shown = target;
    const sp = spin[Math.floor(elapsed / 80) % spin.length];
    const readAll = st.found.reduce((x, f) => x + Math.min(f.bytes, (st.read[f.id] || 0) + (st.cached[f.id] || 0)), 0);
    let stage;
    if (!n && !st.produced) stage = tr('ld.finding');
    else if (st.demo) stage = tr('ld.demo');
    else if (st.real < 1) stage = tr('ld.reading', bytesOf(readAll), bytesOf(st.total));
    else if (!allTicked || st.shown < 0.999) stage = tr('ld.summing', n, bytesOf(st.total));
    else stage = tr('ld.done', n, bytesOf(st.total));
    const lines = [pen.dim + stage + pen.reset, ''];
    for (const f of st.found) {
      const ticked = st.ticked.includes(f.id);
      const read = Math.min(f.bytes, (st.read[f.id] || 0) + (st.cached[f.id] || 0));
      const started = read > 0 || st.order.includes(f.id);
      const mark = ticked ? ok : started ? sp : pen.dim + '·' + pen.reset;
      let how = '';
      if (st.demo) how = ticked ? tr('ld.demoItem') : '';
      else if (ticked) how = st.cached[f.id] >= f.bytes ? tr('ld.cached') : tr('ld.read');
      else if (started && f.bytes) how = tr('ld.readingPct', Math.min(99, Math.floor((read / f.bytes) * 100)));
      else if (!started) how = tr('ld.waiting');
      const size = st.demo ? '' : padStart(bytesOf(f.bytes), 7);
      lines.push(mark + ' ' + (ticked ? '' : pen.dim) + padEnd(nameOf(f), 20) + pen.reset + size + '   ' + pen.dim + how + pen.reset);
    }
    const w = 40;
    const filled = st.shown * w;
    const full = Math.floor(filled);
    const part = filled - full;
    const tip = full < w ? (fine ? (part > 0.5 ? '╸' : '') : '') : '';
    const rest = w - full - (tip ? 1 : 0);
    lines.push('');
    lines.push((fine ? pen.fg('#b5694a') + '━'.repeat(full) + tip + pen.reset + pen.dim + '─'.repeat(rest) : '='.repeat(full) + pen.dim + '-'.repeat(w - full)) + pen.reset + '  ' + padStart(Math.round(st.shown * 100) + '%', 4));
    let s = '\x1b[?2026h' + (st.drawn ? `\x1b[${st.drawn}F` : '\x1b[?25l');
    for (const l of lines) s += '\x1b[2K  ' + l + '\n';
    // 行数变少时把多出来的旧行擦掉
    for (let i = lines.length; i < st.drawn; i++) s += '\x1b[2K\n';
    if (st.drawn > lines.length) s += `\x1b[${st.drawn - lines.length}F`;
    err.write(s + '\x1b[?2026l');
    st.drawn = lines.length;
    return allTicked && st.shown >= 0.999 && elapsed >= MIN_LOAD_MS;
  };
  const timer = live ? setInterval(draw, 16) : null;
  const restore = () => live && err.write('\x1b[?25h');
  process.once('exit', restore);
  const markDone = (id) => {
    if (!st.order.includes(id)) st.order.push(id);
  };
  const report = await produce(
    // 演示数据没写 --year 时用它自己固定的年份（2026），不跟着今天变
    { year: o.demo && !o.yearSet ? undefined : o.year, zone: o.zone, only: o.only, extra: o.extra, cache: o.cache !== false, who: o.who, demo: o.demo, lang: getLang(), bundles: o.cmd === 'export' ? [] : o.bundles, raw: o.cmd === 'export' },
    {
      onFound(found) {
        st.found = found.slice();
        st.done = {};
        st.cached = {};
        st.read = {};
        st.order = [];
        st.ticked = [];
        st.total = found.reduce((x, f) => x + f.bytes, 0) || 1;
        st.real = 0;
        if (tap) Object.assign(tap, { found: found.length, total: st.total, read: 0 });
      },
      onBytes(src, n) {
        st.read[src] = (st.read[src] || 0) + n;
      },
      onGroup(src, bytes, cached) {
        st.done[src] = (st.done[src] || 0) + bytes;
        if (cached) st.cached[src] = (st.cached[src] || 0) + bytes;
        const f = st.found.find((x) => x.id === src);
        if (f && st.done[src] >= f.bytes) markDone(src);
      },
      onProgress(done, total) {
        st.real = total ? Math.min(1, done / total) : 1;
        if (tap) Object.assign(tap, { read: Math.min(done, total), total: total || tap.total });
      },
      onZone(z) {
        st.zone = tr('ld.zone', z.from);
      },
    }
  );
  if (o.demo) st.found = report.books.map((b) => ({ id: b.id, name: b.name, bytes: 0 }));
  for (const f of st.found) markDone(f.id);
  st.real = 1;
  st.produced = true;
  if (live) {
    // 等勾都出完、进度条走完（最少 2.6 秒），再停一下让最后一个勾被看见
    while (!draw()) await new Promise((r) => setTimeout(r, 16));
    await new Promise((r) => setTimeout(r, 420));
    clearInterval(timer);
    err.write(`\x1b[${st.drawn}F` + '\x1b[J\x1b[?25h');
  }
  if (live && st.zone) err.write('  ' + pen.dim + st.zone + pen.reset + '\n');
  if (live && report.zoneNote && !report.zoneNote.applied) err.write('  ' + pen.dim + tr('ld.zoneOff') + pen.reset + '\n');
  return report;
}

function nothingFound(o) {
  console.log('\n' + tr('cli.nothing', o.only ? 1 : 0, o.year, ORDER.map((id) => brandText(id, getLang()).name).join(', '), PRODUCT.bin) + '\n');
}

function openBrowser(url) {
  try {
    const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    const c = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    c.on('error', () => {});
    c.unref();
  } catch {}
}

// 演示数据按语言另出一份：英文界面里的项目名、口头禅也是英文。真实数据原样，不重算。
function demoVariant(report, o) {
  if (!report.demo) return null;
  return (lang) => {
    const r = demoReport({ year: report.year, who: o.who, lang });
    r.home = PRODUCT.home;
    return r;
  };
}

// report 可以是还在读的 Promise：网页先打开，读取进度（tap）在网页里看
async function startServer(report, o, tap = null) {
  const { serve } = await import('../node/server.js');
  const want = +process.env.PORT || o.port || 4731;
  const variant = o.demo ? demoVariant({ demo: true, year: o.yearSet ? o.year : undefined }, o) : null;
  const opts = { variant, progress: tap ? () => tap : null };
  try {
    return await serve(report, { port: want, ...opts });
  } catch {
    return await serve(report, { port: 0, ...opts }); // 端口被占了就随便换一个
  }
}

function saveHTML(report, name, style, o = {}) {
  const file = path.resolve(typeof name === 'string' ? name : tr('v.fileBase') + '-' + report.year + '.html');
  const v = demoVariant(report, o);
  const lang = getLang(); // 演示数据按中英各出一份时会换掉当前语言，出完换回来（不然下面的提示变成英文）
  fs.writeFileSync(file, exportHTML(report, style, v ? { zh: v('zh'), en: v('en') } : null));
  setLang(lang);
  return file;
}

const shelfOf = (report) => (report.all ? [report.all, ...report.books] : report.books);

// ---------- 剪贴板 ----------
export function copyText(text) {
  const tries =
    process.platform === 'win32'
      ? [['clip', [], Buffer.from(text.replace(/\n/g, '\r\n'), 'utf16le')]] // clip 认 UTF-16LE，不带 BOM，不然开头多一个看不见的字
      : process.platform === 'darwin'
        ? [['pbcopy', [], Buffer.from(text)]]
        : [
            ['wl-copy', [], Buffer.from(text)],
            ['xclip', ['-selection', 'clipboard'], Buffer.from(text)],
            ['xsel', ['--clipboard', '--input'], Buffer.from(text)],
          ];
  for (const [cmd, args, input] of tries) {
    try {
      const r = spawnSync(cmd, args, { input, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: 4000, env: { ...process.env, LANG: process.env.LANG || 'en_US.UTF-8' } });
      if (r.status === 0) return true;
    } catch {}
  }
  return false;
}

// 把图片本身放进系统剪贴板，好直接粘进微信、朋友圈。只用系统自带的：Windows 的 PowerShell（System.Windows.Forms），
// 苹果的 osascript；Linux 有 wl-copy 或 xclip 就用，没有就算了。放进去以后再读回来确认真有图，才算成功。
export function imageClipCommands(file, platform = process.platform) {
  if (platform === 'win32') {
    const ps =
      "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Windows.Forms;Add-Type -AssemblyName System.Drawing;" +
      '$img=[System.Drawing.Image]::FromFile($env:NIANLUN_IMG);[System.Windows.Forms.Clipboard]::SetImage($img);$img.Dispose();' +
      'if(-not [System.Windows.Forms.Clipboard]::ContainsImage()){exit 3}';
    return [['powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', ps]]];
  }
  if (platform === 'darwin') return [['osascript', ['-e', 'on run argv', '-e', 'set the clipboard to (read (POSIX file (item 1 of argv)) as «class PNGf»)', '-e', 'end run', file]]];
  return [
    ['wl-copy', ['--type', 'image/png'], true],
    ['xclip', ['-selection', 'clipboard', '-t', 'image/png', '-i', file]],
  ];
}

export function copyImage(file) {
  if (!file || !fs.existsSync(file)) return false;
  for (const [cmd, args, viaStdin] of imageClipCommands(file)) {
    try {
      const r = spawnSync(cmd, args, { input: viaStdin ? fs.readFileSync(file) : undefined, stdio: [viaStdin ? 'pipe' : 'ignore', 'ignore', 'ignore'], windowsHide: true, timeout: 15000, env: { ...process.env, NIANLUN_IMG: file } });
      if (r.status === 0) return true;
    } catch {}
  }
  return false;
}

// 写分享图（SVG，能转就再出一张 PNG）。PNG 放进剪贴板；放不进（或没有 PNG）才退回复制文字版，并老实说。
// dir 默认当前文件夹；NIANLUN_NO_CLIP 时不碰剪贴板（测试用）。
async function writeShare(report, book, o) {
  const dir = path.resolve(o.out || '.');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, shareName(report, book, o.style, 'svg'));
  fs.writeFileSync(file, styledShareSVG(report, book, { full: o.full, fontCSS: fontCSS(), style: o.style }));
  const png = o.png === false ? null : await svgToPng(file, file.replace(/\.svg$/, '.png'));
  const text = shareText(report, book, { full: o.full });
  const clip = !process.env.NIANLUN_NO_CLIP && !o.noClip;
  const imgCopied = clip && png ? copyImage(png) : false;
  return { file, png, text, imgCopied, copied: clip && !imgCopied ? copyText(text) : false };
}

// 存这一页（终端里按 P）：一页一张图，SVG 加 PNG（手机一屏的 1080×1350）；不碰剪贴板。
// 成绩单、分享页存的是简约分享图。和分享图同一条规矩：不带项目名、文件名和你说过的话（--full 才带）。
async function writePage(report, book, page, o) {
  if (page.id !== 'card') return writeShare(report, book, { ...o, style: 'minimal', noClip: true });
  const card = page.full || page.card;
  const dir = path.resolve(o.out || '.');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, pageName(report, book, card, tr('v.fileBase'), 'svg'));
  fs.writeFileSync(file, pageSVG(report, book, card, { fontCSS: fontCSS(), full: o.full }));
  const png = o.png === false ? null : await svgToPng(file, file.replace(/\.svg$/, '.png'), { scale: 1 });
  return { file, png };
}

function pickBook(report, o) {
  const books = shelfOf(report);
  if (!o.book) return books[0];
  const b = books.find((x) => x.id === o.book);
  if (!b) {
    console.error('\n  ' + tr('e.book', o.book, books.map((x) => x.id).join(', ')) + '\n');
    process.exitCode = 2;
  }
  return b;
}

// ---------- 一次打完（重定向、管道、--plain、窗口太小、不能读按键）：不放动画、不等按键 ----------
// go：底下去网页版的出口（'cmd' 写出命令；{ url } 已经打开了）
function printCard(report, book, style, pen, fine, bg, go = 'cmd') {
  const theme = themeOf(book, false, bg);
  const cols = process.stdout.columns || 80;
  const pad = '  ';
  const ctx = { t: 1, fine, color: pen.color, bg, cols };
  const show = (r) => (pad + paint(r, theme, pen) + pen.reset).replace(/\s+$/, '');
  const lines = styleRows(style, report, book, ctx).map(show);
  console.log(['', ...lines, '', ...exitRows(go, ctx).map(show), ''].join('\n'));
}

async function printStory(report, book, pen, fine, bg) {
  const { renderCard } = await import('./render.js');
  const iw = 60;
  const theme = themeOf(book, false, bg);
  const out = [];
  book.cards.forEach((card, i) => {
    const rows = renderCard(card, book, report, { iw, fine, color: pen.color, bg, compact: false, index: i, total: book.cards.length, more: true });
    out.push('');
    for (const r of rows) out.push(('  ' + ' '.repeat(r.indent || 0) + paint(r, theme, pen) + pen.reset).replace(/\s+$/, ''));
  });
  console.log(out.join('\n') + '\n');
}

// 能不能开翻页界面：输入输出都是终端、能读单个按键、窗口不太小
function canInteract(o) {
  const out = process.stdout;
  const input = process.stdin;
  if (o.plain || process.env.NIANLUN_NO_WAIT) return false;
  if (!out.isTTY || !input.isTTY || typeof input.setRawMode !== 'function') return false;
  return (out.columns || 80) >= 40 && (out.rows || 24) >= 10;
}

// ---------- 网页版：先开网页，读取进度在网页里按数据量走，读完自动出画册 ----------
async function webMain(o, errPen, fine) {
  const tap = { found: 0, read: 0, total: 0, ready: false, quiet: true };
  const reportP = load(o, errPen, fine, tap).then((r) => {
    r.home = PRODUCT.home;
    mergeNotes(r, errPen);
    tap.ready = true;
    return r;
  });
  const { url } = await startServer(reportP, o, tap);
  console.log('\n  ' + tr('cli.webLoading', url) + '\n  ' + tr('go.safe') + '\n');
  // 网页默认打开「详细」；写了 --style 就打开那一套
  const ws = o.webStyle || 'detailed';
  if (o.open !== false && !process.env.PORT) openBrowser(url + (o.book ? '#/' + o.book + '/' + ws : ws !== 'detailed' ? '#/-/' + ws : ''));
  await reportP;
}

// ---------- 多台电脑：导出、合并时的提示 ----------
function mergeNotes(report, pen) {
  const m = report.merged;
  if (!m) return;
  const say = (t) => process.stderr.write('  ' + pen.dim + t + pen.reset + '\n');
  const base = (f) => path.basename(f || '');
  for (const x of m.skipped) say(x.why === 'self' ? tr('mg.self', base(x.file)) : x.why === 'year' ? tr('mg.year', base(x.file), x.year, report.year) : tr('mg.older', base(x.file), x.name));
  for (const x of m.dupSources) say(tr('mg.dup', x.name, brandText(x.src, getLang()).name));
  for (const x of m.zones) say(tr('mg.zone', x.name, x.zone, report.zone));
  if (m.used.length) say(tr('mg.ok', m.machines, m.used.map((x) => x.name).join(getLang() === 'en' ? ', ' : '、')));
}

function exportMain(report, o, pkg) {
  if (!report.raw || !report.books.length) {
    console.log('\n  ' + tr('ex.empty') + '\n');
    process.exitCode = 1;
    return;
  }
  const m = machineOf();
  const safe = String(m.name).replace(/[^\w.-]+/g, '-').slice(0, 40) || 'pc';
  let file = path.resolve(o.out || '.');
  if (!/\.json$/i.test(file)) {
    fs.mkdirSync(file, { recursive: true });
    file = path.join(file, 'nianlun-' + safe + '-' + report.year + '.json');
  } else fs.mkdirSync(path.dirname(file), { recursive: true });
  const b = makeBundle(report.raw, { version: pkg.version || '', machine: m });
  fs.writeFileSync(file, JSON.stringify(b));
  const S = (report.all || report.books[0]).stats;
  console.log('\n  ' + tr('ex.saved', file) + '\n  ' + tr('ex.what', num(S.totals.sessions), num(S.totals.tokens), S.activeDays) + '\n  ' + tr('ex.next', PRODUCT.bin, path.basename(file)) + '\n');
}

// ---------- 入口 ----------
export async function main(argv) {
  process.removeAllListeners('warning');
  process.on('warning', () => {}); // Node 自带的 SQLite 还标着「实验性」，那行提示对用的人没用
  setLang(pickLang(argv));
  const pkg = readPkg();
  setHome(pkg.homepage || (pkg.repository && (pkg.repository.url || pkg.repository)) || '');
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error('\n  ' + e.message + '\n');
    process.exitCode = 2;
    return;
  }
  if (o.cmd === 'help') return console.log(tr('help', PRODUCT));
  if (o.cmd === 'version') return console.log(pkg.version);
  if (o.cmd === 'check') {
    process.exitCode = await checkMain(o);
    return;
  }
  if (o.merge.length && o.cmd !== 'export') {
    try {
      o.bundles = o.merge.map((f) => ({ ...readBundle(f), file: f }));
    } catch (e) {
      if (!(e instanceof BundleError)) throw e;
      console.error('\n  ' + tr('e.bundle.' + e.code, e.file, e.extra) + '\n');
      process.exitCode = 2;
      return;
    }
  }

  const pen = makePen(o.plain ? 1 : colorDepth(process.stdout));
  const errPen = makePen(colorDepth(process.stderr));
  const fine = fineGlyphs();
  if (o.cmd === 'web' && !o.html && !o.json) return webMain(o, errPen, fine);
  const report = await load(o, errPen, fine);
  report.home = PRODUCT.home;
  if (o.cmd === 'export') return exportMain(report, o, pkg);
  mergeNotes(report, errPen);

  if (o.json) {
    process.stdout.write(JSON.stringify(report) + '\n');
    return;
  }
  if (o.cmd === 'list') {
    const got = new Map(report.books.map((b) => [b.id, b]));
    console.log('');
    for (const id of ORDER) {
      const b = got.get(id);
      console.log('  ' + padEnd(brandText(id, getLang()).name, 16) + (b ? padStart(tr('u.days', b.stats.activeDays), 10) + padStart(tr('u.prompts', num(b.stats.totals.u)), 16) : pen.dim + '    ' + tr('cli.notFound') + pen.reset));
    }
    console.log('');
    return;
  }
  if (!report.books.length && o.cmd !== 'web') {
    nothingFound(o);
    return;
  }
  if (o.html) {
    const file = saveHTML(report, o.html, o.webStyle || 'detailed', o);
    console.log('\n  ' + tr('cli.htmlSaved', file) + '\n');
    return;
  }
  let book = pickBook(report, o);
  if (!book) return;
  // --title：把年度称号换成自己点亮过的另一个（称号页、成绩单、分享图、文字版都跟着换）
  if (o.title) {
    const nb = withTitle(book, o.title);
    if (!nb) {
      console.error('\n  ' + tr('e.title', o.title, titleChoices(book).map((c) => c.name).join(getLang() === 'zh' ? '、' : ', ')) + '\n');
      process.exitCode = 2;
      return;
    }
    book = nb;
  }

  if (o.cmd === 'share') {
    const r = await writeShare(report, book, o);
    console.log('');
    if (r.png) console.log('  ' + tr('cli.sharePng', r.png));
    console.log('  ' + tr('cli.shareSvg', r.file));
    if (!r.png && o.png !== false) console.log('  ' + pen.dim + tr('cli.noPng', PRODUCT.bin) + pen.reset);
    console.log('');
    if (r.imgCopied) {
      // 图片在剪贴板里：这是主角，文字版不再刷一大段
      console.log('  ' + pen.bold + tr('cli.imgCopied') + pen.reset + (o.full ? '' : pen.dim + '  ' + tr('cli.notFull') + pen.reset));
    } else {
      // 没放进去就老实说，写出图片在哪；文字版作为退路
      if (process.env.NIANLUN_NO_CLIP) {
        // 测试：不碰剪贴板，什么都不说
      } else if (r.png) console.log('  ' + pen.bold + tr('cli.imgNotCopied', r.png) + pen.reset);
      else console.log('  ' + pen.bold + tr('cli.imgNoPng') + pen.reset);
      console.log('');
      console.log(r.text.replace(/^/gm, '    '));
      console.log('');
      if (r.copied) console.log('  ' + tr('cli.textCopied') + (o.full ? '' : pen.dim + '  ' + tr('cli.notFull') + pen.reset));
      else console.log('  ' + tr('cli.copyBy'));
    }
    console.log('');
    return;
  }

  // 终端底色：问一下终端，问不到看 COLORFGBG，都没有就当深色
  const bg = o.plain ? null : (await queryBg()) || envBg();

  if (!canInteract(o)) {
    if (o.cmd === 'story') await printStory(report, book, pen, fine, bg);
    else printCard(report, book, o.style, pen, fine, bg);
    return;
  }

  // 默认（nianlun）：一屏成绩单，Enter 去网页版；nianlun story：原来逐页的完整终端版
  const brief = o.cmd !== 'story';
  let server = null;
  const res = await runViewer(report, book, o, pen, fine, {
    bg,
    brief,
    share: (style) => writeShare(report, book, { ...o, style }),
    savePage: (page) => writePage(report, book, page, o),
    async web(style) {
      if (!server) server = await startServer(report, o);
      // 从终端打开网页：直接进「详细」（网页版的默认样子），右上角能切到「简约」
      openBrowser(server.url + '#/' + book.id + '/detailed');
      return server.url;
    },
  });
  if (res.web) {
    // 按了 Enter：成绩单留在终端里，网页版开着，直到 Ctrl+C
    try {
      if (!server) server = await startServer(report, o);
    } catch {
      printCard(report, book, res.style, pen, fine, bg);
      console.log('  ' + tr('go.fail', PRODUCT.bin) + '\n');
      process.exit(1);
    }
    const url = server.url + '#/' + book.id + '/detailed';
    printCard(report, book, res.style, pen, fine, bg, { url: server.url });
    if (o.open !== false) openBrowser(url);
    return;
  }
  if (server) server.server.close();
  // 翻页界面在备用屏里，退出后原来的终端里什么都没留下：把成绩单打在这里，底下写清怎么去网页版
  printCard(report, book, res.style, pen, fine, bg);
  process.exit(0);
}
