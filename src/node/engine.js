// 一站式：扫描 → 必要时纠正时区 → 拼成报告。命令行和图形版都从这里拿结果。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, guessOffset } from '../core/report.js';
import { makeClock, systemZone } from '../core/time.js';
import { demoReport } from './demo.js';
import { cacheDir } from './io.js';
import { loadUserPrices } from './prices.js';
import { scan } from './scan.js';
import { mergeBundles, readBundle } from './bundle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function offsetHours(zone, t) {
  const p = makeClock(zone).parts(t);
  const u = new Date(t);
  const local = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  const utc = Date.UTC(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes());
  return Math.round((local - utc) / 3600000);
}

function isChinese() {
  try {
    const loc = Intl.DateTimeFormat().resolvedOptions().locale || '';
    return /^zh/i.test(loc) || /^zh/i.test(process.env.LANG || '');
  } catch {
    return false;
  }
}

export async function produce(opts = {}, hooks = {}) {
  if (opts.demo) return demoReport({ year: opts.year, who: opts.who, lang: opts.lang });
  const year = opts.year || new Date().getFullYear();
  let zone = opts.zone || systemZone();
  let zoneNote = null;
  // 上次已经发现电脑时区和作息对不上的话，这次直接用纠正后的，不用再读两遍
  const memo = path.join(cacheDir(), 'zone.json');
  if (!opts.zone) {
    try {
      const m = JSON.parse(fs.readFileSync(memo, 'utf8'));
      if (m.from === zone && m.to) {
        zoneNote = { from: zone, to: m.to, applied: true, remembered: true };
        zone = m.to;
      }
    } catch {}
  }
  const base = { year, only: opts.only, extra: opts.extra || [], cache: opts.cache !== false, onProgress: hooks.onProgress, onFound: hooks.onFound, onGroup: hooks.onGroup, onBytes: hooks.onBytes };
  let r = await scan({ ...base, zone });
  if (!opts.zone && !zoneNote) {
    // 电脑时区和作息对不上（比如开着代理、时区被改过）：中文用户按北京时间重算，并告诉他
    const guess = guessOffset(r.shards);
    const sys = offsetHours(zone, Date.now());
    if (guess != null) {
      let diff = Math.abs(guess - sys);
      if (diff > 12) diff = 24 - diff;
      if (diff >= 4) {
        if (isChinese() && guess >= 7 && guess <= 9) {
          zoneNote = { from: zone, to: 'Asia/Shanghai', applied: true };
          zone = 'Asia/Shanghai';
          try {
            fs.mkdirSync(cacheDir(), { recursive: true });
            fs.writeFileSync(memo, JSON.stringify({ from: zoneNote.from, to: zone }));
          } catch {}
          if (hooks.onZone) hooks.onZone(zoneNote);
          r = await scan({ ...base, zone });
        } else {
          zoneNote = { from: zone, guess, applied: false };
        }
      }
    }
  }
  // 用户电脑上装了 CC Switch、改过或同步过价格的，用它的价格覆盖内置表；没有就安静地用内置表
  // 别的电脑导出的统计（nianlun export）：并进本机这份再出报告。bundles 是已经读好的，merge 是文件路径
  let merged = null;
  const bundles = opts.bundles || (opts.merge || []).map((f) => ({ ...readBundle(f), file: f }));
  if (bundles.length) merged = mergeBundles(r, bundles);
  const prices = opts.prices === false ? null : loadUserPrices();
  const report = buildReport(r, { who: opts.who || '', prices, lang: opts.lang, machines: merged ? merged.machines : 1 });
  report.merged = merged;
  if (opts.raw) report.raw = r; // 导出用：合并之前就要的话别传 merge
  report.found = r.found;
  report.ms = r.ms;
  report.bytes = r.bytes;
  report.zoneNote = zoneNote;
  return report;
}

// 内嵌字体：data: 地址，分享图和单文件网页都用它，换台电脑也是同一套字
const FONT_FILES = { mono: 'web/fonts/mono.woff2', sans: 'web/fonts/sans.woff2', serif: 'web/fonts/serif.woff2' };
export function fontURLs() {
  const out = {};
  for (const [k, f] of Object.entries(FONT_FILES)) {
    try {
      out[k] = 'data:font/woff2;base64,' + fs.readFileSync(path.join(ROOT, f)).toString('base64');
    } catch {}
  }
  return out;
}

export function fontCSS(urls = fontURLs()) {
  let css = '';
  if (urls.mono) css += `@font-face{font-family:'NL Mono';src:url(${urls.mono}) format('woff2');font-weight:200 700}`;
  if (urls.sans) css += `@font-face{font-family:'NL Sans';src:url(${urls.sans}) format('woff2');font-weight:100 900}`;
  if (urls.serif) css += `@font-face{font-family:'NL Serif';src:url(${urls.serif}) format('woff2');font-weight:200 900}`;
  return css;
}

// 网页版用到的脚本，按依赖顺序；导出单文件时去掉 import/export 拼在一起（各文件顶层的名字不能重复）
export const WEB_MODULES = ['src/core/i18n.js', 'src/core/time.js', 'src/core/fmt.js', 'src/core/color.js', 'src/core/ring.js', 'src/core/share.js', 'src/core/panel.js', 'src/core/album.js', 'src/core/reveal.js', 'src/core/page.js', 'web/dom.js', 'web/album.js', 'web/app.js'];
export const WEB_CSS = ['web/style.css', 'web/album.css'];

// 导出成一个可以直接发给别人、双击就能看的网页文件；默认打开「详细」（画册）
// variants：演示数据的中英两份（{ zh, en }），网页切语言时换整份报告；真实数据不传
export function exportHTML(report, style = 'detailed', variants = null) {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const strip = (code) =>
    code
      .replace(/^import\s[^;]*;\s*$/gm, '')
      .replace(/^export\s+(?=(async\s+)?function|const|let|class)/gm, '');
  const js = WEB_MODULES.map((f) => '// ---- ' + f + '\n' + strip(read(f))).join('\n');
  const urls = fontURLs();
  const css = fontCSS(urls) + '\n' + WEB_CSS.map((f) => read(f).replace(/@font-face\s*\{[^}]*\}\s*/g, '')).join('\n');
  const safe = (s) => s.replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  let html = read('web/index.html');
  html = html.replace(/<link rel="stylesheet" href="[\w.]+" \/>(\s*<link rel="stylesheet" href="[\w.]+" \/>)*/, () => '<style>\n' + css + '\n</style>');
  html = html.replace('<script type="module" src="app.js"></script>', () => '<script>window.__REPORT__ = ' + safe(JSON.stringify(report)) + ';window.__FONTS__ = ' + JSON.stringify(urls) + ';window.__STYLE__ = ' + JSON.stringify(style) + (variants ? ';window.__REPORTS__ = ' + safe(JSON.stringify(variants)) : '') + ';</script>\n    <script type="module">\n' + js + '\n</script>');
  return html;
}

export { ROOT };
