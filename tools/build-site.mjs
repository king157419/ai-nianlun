// 在线演示站：把演示数据导出成静态网页，放到 GitHub Pages（https://king157419.github.io/ai-nianlun/）。
// 用法：npm run site（或 node tools/build-site.mjs [输出目录]，默认 _site/）。
// 走的是 nianlun --demo --html 同一条导出路（exportHTML），只多做几件事：
//   - 中文页 index.html、英文页 en/index.html，各只带一种语言的演示数据，年份固定 2026；
//   - 字体不再内嵌，放 fonts/ 一份，两页用相对地址共用（子路径 /ai-nianlun/ 下也能用）；
//   - 顶上一条「这是演示数据 · 看你自己的：npx ai-nianlun@latest」，带复制按钮、仓库链接、中英切换；
//   - 画册自己的「中 | EN」开关换成这条上的切换（两种语言是两页，不在一页里换）；
//   - 标题、描述、分享卡片（Open Graph）、.nojekyll。
// 没有外部请求，没有统计代码。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportHTML, fontURLs, ROOT } from '../src/node/engine.js';
import { demoReport, DEMO_YEAR } from '../src/node/demo.js';
import { setLang } from '../src/core/i18n.js';

export const SITE = 'https://king157419.github.io/ai-nianlun/';
export const REPO = 'https://github.com/king157419/ai-nianlun';
export const CMD = 'npx ai-nianlun@latest';

const TEXT = {
  zh: {
    htmlLang: 'zh-CN',
    title: 'AI 年轮 · 演示',
    desc: '读你电脑上各家 AI 编程工具的记录，出一份年度总结。这一页是演示数据，一行命令看你自己的。',
    demo: '这是演示数据',
    yours: '看你自己的：',
    copy: '复制',
    copied: '已复制',
    safe: '只读你电脑上的记录，不上传',
    other: 'English',
    otherLang: 'en',
    otherHref: 'en/',
    ogLocale: 'zh_CN',
    img: 'share-zh.png',
  },
  en: {
    htmlLang: 'en',
    title: 'AI Rings · Demo',
    desc: 'Your year with AI coding tools, read from the records on your own computer. This page shows demo data; one command makes yours.',
    demo: 'Demo data',
    yours: 'Get yours:',
    copy: 'Copy',
    copied: 'Copied',
    safe: 'Reads locally, uploads nothing',
    other: '中文',
    otherLang: 'zh-CN',
    otherHref: '../',
    ogLocale: 'en_US',
    img: 'share-en.png',
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const BAR_CSS = `
/* ---- 在线演示站：顶上一条 ---- */
/* 这一条占了多高（--db-h，脚本按实际量），画册原来按整屏算的高度都减掉它 */
body { display: flex; flex-direction: column; }
#app { flex: 1 1 auto; }
.seg.langs { display: none; }
@media (min-width: 761px) {
  body.is-album { height: 100vh; height: 100dvh; overflow: hidden; }
  body.is-album #app { height: auto; min-height: 0; }
  .sharecard { max-height: calc(100dvh - 64px - 64px - 7vh - var(--db-h, 40px)); }
}
/* 手机上画册本来就是整页上下滑：这一条跟着滑走，第一屏照样放得下一整页 */
@media (max-width: 760px) {
  body.is-album #app { min-height: calc(100dvh - var(--db-h, 60px)); }
  .album .stage, .pg { min-height: calc(100dvh - 108px - var(--db-h, 60px)); }
  .sharecard { max-height: calc(100dvh - 54px - 54px - 96px - var(--db-h, 60px)); }
}
.demobar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 14px;
  padding: 7px clamp(14px, 3vw, 40px);
  background: var(--paper2);
  border-bottom: 1px solid var(--al-line);
  color: var(--al-sub);
  font-family: var(--serif);
  font-size: 13px;
  line-height: 1.5;
  letter-spacing: 0.02em;
  position: relative;
  z-index: 6;
}
.demobar .db-tag { color: var(--al-text); }
.demobar .db-get { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; }
.demobar code {
  font-family: 'NL Mono', Consolas, Menlo, monospace;
  font-size: 12.5px;
  color: var(--al-text);
  background: var(--paper);
  border: 1px solid var(--al-line);
  border-radius: 6px;
  padding: 2px 8px;
  white-space: nowrap;
}
.demobar button {
  font: inherit;
  font-size: 12.5px;
  color: var(--al-text);
  background: none;
  border: 1px solid var(--al-line);
  border-radius: 999px;
  padding: 2px 12px;
  min-width: 4.5em;
  cursor: pointer;
  transition: border-color 0.25s, color 0.25s;
}
.demobar button:hover { border-color: var(--al-sub); }
.demobar button.ok { color: var(--tone); border-color: var(--tone); }
.demobar .db-safe { color: var(--al-mute); }
.demobar a { color: var(--al-sub); text-decoration: none; border-bottom: 1px solid var(--al-line); transition: color 0.25s, border-color 0.25s; }
.demobar a:hover { color: var(--al-text); border-color: var(--al-sub); }
.demobar .db-links { display: inline-flex; gap: 14px; }
/* 手机：两行。上面一行命令和复制，下面一行「演示数据 · 不上传 · 仓库 · 切语言」 */
@media (max-width: 760px) {
  .demobar { font-size: 12px; letter-spacing: 0; gap: 4px 10px; padding: 6px 12px 7px; }
  .demobar .db-get { order: -1; flex-basis: 100%; gap: 6px; }
  .demobar code { font-size: 12px; padding: 1px 7px; }
  .demobar button { font-size: 12px; padding: 1px 10px; }
  .demobar .db-links { gap: 10px; }
}
`;

function barHTML(t) {
  return `<div class="demobar" role="note">
      <span class="db-tag">${esc(t.demo)}</span>
      <span class="db-get">${esc(t.yours)}<code id="demo-cmd">${esc(CMD)}</code><button type="button" id="demo-copy" data-copy="${esc(t.copy)}" data-copied="${esc(t.copied)}">${esc(t.copy)}</button></span>
      <span class="db-safe">${esc(t.safe)}</span>
      <span class="db-links"><a href="${esc(REPO)}" rel="noopener">GitHub</a><a id="demo-lang" href="${esc(t.otherHref)}" lang="${esc(t.otherLang)}" hreflang="${esc(t.otherLang)}">${esc(t.other)}</a></span>
    </div>`;
}

// 复制命令（剪贴板不让用就退回老办法）；切语言时带上翻到的那一页（#/all/detailed/3）
const BAR_JS = `<script>
(function () {
  var b = document.getElementById('demo-copy');
  var cmd = document.getElementById('demo-cmd').textContent;
  var timer = 0;
  function done() {
    b.textContent = b.getAttribute('data-copied');
    b.classList.add('ok');
    clearTimeout(timer);
    timer = setTimeout(function () { b.textContent = b.getAttribute('data-copy'); b.classList.remove('ok'); }, 1600);
  }
  function old() {
    var ta = document.createElement('textarea');
    ta.value = cmd;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
    done();
  }
  b.addEventListener('click', function () {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(cmd).then(done, old);
    else old();
  });
  var bar = document.querySelector('.demobar');
  function fit() { document.documentElement.style.setProperty('--db-h', bar.offsetHeight + 'px'); }
  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(bar);
  else window.addEventListener('resize', fit);
  var l = document.getElementById('demo-lang');
  l.addEventListener('click', function () { l.href = l.getAttribute('href').split('#')[0] + location.hash; });
})();
</script>`;

function pageHTML(lang) {
  const t = TEXT[lang];
  setLang(lang);
  const report = demoReport({ year: DEMO_YEAR, lang });
  report.home = REPO;
  let html = exportHTML(report, 'detailed', null);
  // 字体：内嵌的 data: 地址换成站里的一份文件
  const prefix = lang === 'en' ? '../' : '';
  const urls = fontURLs();
  for (const k in urls) html = html.split('url(' + urls[k] + ')').join("url('" + prefix + 'fonts/' + k + ".woff2')");
  const fontsJSON = ';window.__FONTS__ = ' + JSON.stringify(urls);
  if (!html.includes(fontsJSON)) throw new Error('exportHTML 的字体写法变了，build-site 要跟着改');
  html = html.replace(fontsJSON, () => ';window.__FONTDIR__ = ' + JSON.stringify(prefix + 'fonts/') + ';window.__LANG__ = ' + JSON.stringify(lang));
  // 头部：语言、标题、描述、分享卡片
  const url = SITE + (lang === 'en' ? 'en/' : '');
  const head = [
    `<title>${esc(t.title)}</title>`,
    `<meta name="description" content="${esc(t.desc)}" />`,
    `<link rel="alternate" hreflang="zh-CN" href="${SITE}" />`,
    `<link rel="alternate" hreflang="en" href="${SITE}en/" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(t.title)}" />`,
    `<meta property="og:description" content="${esc(t.desc)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE}${t.img}" />`,
    `<meta property="og:locale" content="${t.ogLocale}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    // 字体没到之前画册的字先藏着：宋体和命令用的等宽字一开始就要，首屏少空白一会儿
    `<link rel="preload" href="${prefix}fonts/serif.woff2" as="font" type="font/woff2" crossorigin />`,
    `<link rel="preload" href="${prefix}fonts/mono.woff2" as="font" type="font/woff2" crossorigin />`,
  ].join('\n    ');
  html = html.replace('<html lang="zh-CN">', `<html lang="${t.htmlLang}">`).replace(/<title>[^<]*<\/title>/, () => head);
  html = html.replace('</style>', () => BAR_CSS + '</style>');
  html = html.replace('<main id="app"></main>', () => barHTML(t) + '\n    <main id="app"></main>');
  html = html.replace('</body>', () => BAR_JS + '\n  </body>');
  return html;
}

export function buildSite(out = path.join(ROOT, '_site')) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'en'), { recursive: true });
  fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), pageHTML('zh'));
  fs.writeFileSync(path.join(out, 'en', 'index.html'), pageHTML('en'));
  setLang('zh');
  for (const k of ['mono', 'sans', 'serif']) fs.copyFileSync(path.join(ROOT, 'web/fonts', k + '.woff2'), path.join(out, 'fonts', k + '.woff2'));
  fs.copyFileSync(path.join(ROOT, 'docs/图/风格/分享图-详细-中.png'), path.join(out, 'share-zh.png'));
  fs.copyFileSync(path.join(ROOT, 'docs/图/风格/分享图-详细-英.png'), path.join(out, 'share-en.png'));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildSite(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
  console.log('演示站已生成：' + out);
}
