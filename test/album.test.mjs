import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { setLang, useLang } from '../src/core/i18n.js';
import { albumSVG, bandParts, dayTones, knitHalves, monthRows, timelineSVG, toneOf, versusField, waveSVG, weaveSVG } from '../src/core/album.js';
import { demoReport } from '../src/node/demo.js';
import { exportHTML, WEB_MODULES } from '../src/node/engine.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CJK = /[㐀-鿿　-〿！-｠]/;
const report = demoReport({ year: 2026, lang: 'zh' });

test('画册分享卡：中英文各一张，底部印着「来一份你的」，英文版没有中文', () => {
  useLang(report, 'zh');
  const zh = albumSVG(report, report.all);
  assert.ok(zh.includes('来一份你的：npx ai-nianlun'));
  assert.ok(zh.includes(report.all.title.name));
  useLang(report, 'en');
  const en = albumSVG(report, report.all);
  assert.ok(en.includes('Get yours: npx ai-nianlun'));
  const texts = [...en.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  assert.ok(texts.length > 8);
  for (const t of texts) assert.ok(!CJK.test(t), t);
  for (const b of report.books) assert.ok(albumSVG(report, b).startsWith('<svg'), b.id);
  setLang('zh');
});

test('画册的图都从数据里来：一天一根线、一月一行、两半针织、24 小时一条曲线', () => {
  const S = report.all.stats;
  const weave = weaveSVG(report, report.all);
  assert.strictEqual((weave.match(/<(line|circle) /g) || []).length, S.cal.length);
  // 聚合版每天按那天用得最多的一家上色，至少出现两种颜色
  assert.ok(new Set(dayTones(report, report.all)).size >= 2);
  const rows = monthRows(report, report.all);
  assert.strictEqual(rows.length, 12);
  assert.strictEqual(rows.reduce((x, r) => x + r.days, 0), S.cal.slice(0, report.elapsed).filter((x) => x > 0).length);
  const halves = knitHalves(report, report.all, 100);
  assert.strictEqual(halves.length, 2);
  assert.ok(halves[0].svg.includes('stroke=') || halves[1].svg.includes('stroke='), '最忙那天要圈出来');
  const w = waveSVG(report.all);
  assert.ok(w.svg.includes('pathLength="1"') && w.peak >= 0 && w.peak <= 1);
  const tl = timelineSVG(report, report.all);
  assert.ok(tl.span && tl.span.from < tl.span.to);
  // 你说一粒、它回一片：比例不大时一粒一个，太大就按比例缩到 500 粒
  assert.strictEqual(versusField(501, '#888').n, 501);
  const big = versusField(4000, '#888');
  assert.strictEqual(big.n, 500);
  assert.strictEqual(big.per, 8);
  const parts = bandParts([{ label: 'a', value: 3 }, { label: 'b', value: 1 }], '#8e6b56');
  assert.strictEqual(parts[0].share, 0.75);
  // 每家固定一个颜色，认不出的也给一个
  assert.strictEqual(toneOf('claude'), toneOf('claude'));
  assert.notStrictEqual(toneOf('claude'), toneOf('codex'));
  assert.match(toneOf('nobody', '#336699'), /^#[0-9a-f]{6}$/);
});

test('网页不再画年轮：前端代码里不调用年轮，也没有同心圆', () => {
  for (const f of ['web/app.js', 'web/album.js', 'src/core/album.js', 'web/index.html']) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/ringPaths|ringGeometry/.test(code), f);
  }
  assert.ok(!/circle cx='32' cy='32'/.test(fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8')), '图标不再是一圈圈的年轮');
});

test('单文件网页：默认打开「详细」（画册），两份样式表和画册脚本都在里面，脚本能解析', () => {
  const html = exportHTML(report);
  assert.ok(html.includes('window.__STYLE__ = "detailed"'));
  assert.ok(!/<link rel="stylesheet"/.test(html));
  assert.ok(html.includes('.pg-cover') && html.includes('.seg button.on') && !html.includes('.heatv') && !html.includes('.paper {'));
  assert.ok(html.includes("font-family:'NL Serif'"));
  for (const f of WEB_MODULES) assert.ok(html.includes('// ---- ' + f), f);
  const js = html.slice(html.indexOf('<script type="module">') + 22, html.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new vm.Script(js), '拼起来的脚本有语法错误（多半是两个文件顶层重名）');
  assert.ok(exportHTML(report, 'minimal').includes('window.__STYLE__ = "minimal"'));
});
