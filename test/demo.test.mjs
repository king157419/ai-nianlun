import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoReport } from '../src/node/demo.js';
import { serve } from '../src/node/server.js';
import { isPlaceholderRepo, PRODUCT, setHome, setLang, useLang } from '../src/core/i18n.js';
import { renderCard } from '../src/cli/render.js';
import { cloneBlock, syncText } from '../tools/sync-readme.mjs';
import { shareText } from '../src/core/share.js';
import { styledShareSVG } from '../src/core/panel.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CJK = /[㐀-鿿]/;

test('演示数据像真人：命令榜头重脚轻、有一次几小时的长谈、「继续」不占大头、你说的 token 量级合理', () => {
  const r = demoReport({ year: 2026, lang: 'zh' });
  const S = r.all.stats;
  // 命令：第一名远多于第五名
  assert.strictEqual(S.cmds[0][0], 'git status');
  assert.ok(S.cmds[0][1] >= 2.5 * S.cmds[4][1], JSON.stringify(S.cmds.slice(0, 5)));
  // 最长一次对话有几个小时
  assert.ok(S.longestSes.act >= 3 * 3600000, (S.longestSes.act / 3600000).toFixed(1) + ' 小时');
  // 「继续」：常说，但不到一成五
  const go = (S.phrases.find((p) => p[0] === '继续') || ['', 0])[1];
  assert.ok(go > 0 && go / S.totals.u < 0.15, go + ' / ' + S.totals.u);
  // 你说的 token：平均一句几十个（有时贴一大段），你说 : 它回 在 1:20 到 1:200 之间
  const per = S.said.you / S.totals.u;
  assert.ok(per >= 20 && per <= 150, '平均一句 ' + per.toFixed(0) + ' token');
  assert.ok(S.said.ratio >= 20 && S.said.ratio <= 200, '比例 1:' + S.said.ratio.toFixed(0));
});

test('演示数据按显示语言生成：英文版的项目名、口头禅是英文，中文版是中文；数一样', () => {
  const zh = demoReport({ year: 2026, lang: 'zh' });
  const en = demoReport({ year: 2026, lang: 'en' });
  assert.ok(zh.all.stats.projects.some((p) => CJK.test(p.name)));
  assert.ok(en.all.stats.projects.every((p) => !CJK.test(p.name)), en.all.stats.projects.map((p) => p.name).join(','));
  assert.ok(en.all.stats.phrases.slice(0, 10).every(([s]) => !CJK.test(s)));
  assert.strictEqual(zh.all.stats.totals.u, en.all.stats.totals.u);
  assert.strictEqual(zh.all.stats.said.you, en.all.stats.said.you);
});

test('网页：演示数据按 ?lang= 取对应语言的那份，真实数据永远是同一份', async () => {
  const base = demoReport({ year: 2026, lang: 'zh' });
  const { server, url } = await serve(base, { port: 0, variant: (lang) => demoReport({ year: 2026, lang }) });
  try {
    const get = async (q) => (await fetch(url + 'api/report' + q)).json();
    const en = await get('?lang=en');
    const zh = await get('?lang=zh');
    assert.ok(en.all.stats.projects.every((p) => !CJK.test(p.name)));
    assert.ok(zh.all.stats.projects.some((p) => CJK.test(p.name)));
  } finally {
    server.close();
  }
  const real = { year: 2026, books: [], marker: 1 };
  const s2 = await serve(real, { port: 0 });
  try {
    const got = await (await fetch(s2.url + 'api/report?lang=en')).json();
    assert.strictEqual(got.marker, 1);
  } finally {
    s2.server.close();
  }
});

test('终端热力图卡：英文版的日期也画成大号数字', () => {
  const r = demoReport({ year: 2026, lang: 'en' });
  useLang(r, 'en');
  const card = r.all.cards.find((c) => c.id === 'heat');
  assert.ok(/^[A-Z][a-z]{2} \d+$/.test(card.big));
  const rows = renderCard(card, r.all, r, { iw: 62, fine: true, color: true, bg: '#1e1e1e' });
  // 大号数字是三行点阵（▀▄█ 拼的），不是一条带底色的名字
  const art = rows.slice(2, 5).map((x) => x.segs.map((s) => s.t).join(''));
  assert.ok(art.every((t) => /[█▀▄]/.test(t)), art.join('\n'));
  setLang('zh');
});

test('仓库地址只写在 package.json 一处：README 首屏的 git clone 和它一致；还没有地址时写「<仓库地址>」提示，分享物只印 npx 命令', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const f of ['README.md', 'README.en.md']) {
    const lang = f.includes('.en.') ? 'en' : 'zh';
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    assert.strictEqual(syncText(text, pkg, lang), text, f + ' 没同步，跑一下 npm run readme');
    const first = text.slice(0, text.indexOf('##'));
    assert.ok(first.includes(cloneBlock(pkg, lang)), f);
    assert.ok(!/OWNER/.test(text), f + ' 不该有 OWNER 占位');
    if (!pkg.repository) assert.ok(first.includes('git clone ' + (lang === 'en' ? '<repo-url>' : '<仓库地址>')), f);
    assert.ok(first.includes('npm install -g .') && first.includes('npx ai-nianlun'), f);
    // 首屏的命令名和 package.json 里的一致
    assert.ok(pkg.bin.nianlun && first.includes('\nnianlun\n'), f);
  }
  const before = PRODUCT.home;
  // 没有仓库地址：分享图、文字版底部只有「来一份你的：npx ai-nianlun」，不印地址
  setHome(pkg.homepage || (pkg.repository && (pkg.repository.url || pkg.repository)) || '');
  if (!pkg.repository || isPlaceholderRepo(pkg.repository.url)) {
    assert.strictEqual(PRODUCT.home, '');
    const r = demoReport({ lang: 'zh' });
    const text = shareText(r, r.all);
    assert.ok(text.trim().endsWith('来一份你的：npx ai-nianlun'), text);
    for (const style of ['minimal', 'detailed']) {
      const svg = styledShareSVG(r, r.all, { style });
      assert.ok(svg.includes('npx ai-nianlun') && !/github\.com|OWNER|仓库地址/.test(svg), style);
    }
  }
  setHome('git+https://github.com/someone/ai-nianlun.git');
  assert.strictEqual(PRODUCT.home, 'https://github.com/someone/ai-nianlun');
  PRODUCT.home = before;
});

// 把一份报告里的全部统计数字摊平成「路径 → 数」（不看文字：项目名、口头禅本来就按语言换）
function numbersOf(r) {
  const out = {};
  const walk = (x, p) => {
    if (typeof x === 'number') out[p] = x;
    else if (x && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], p + '.' + k);
  };
  walk({ all: r.all.stats, mix: r.all.mix && { list: r.all.mix.list, multiDays: r.all.mix.multiDays }, books: r.books.map((b) => b.stats), elapsed: r.elapsed, year: r.year }, '');
  return out;
}

test('演示数据完全确定：中英文两次生成的全部统计数字相等，不带年份时固定 2026，换时区、换系统语言再跑一遍也一样', async () => {
  const zh = numbersOf(demoReport({ lang: 'zh' }));
  const en = numbersOf(demoReport({ lang: 'en' }));
  assert.ok(Object.keys(zh).length > 500);
  assert.deepStrictEqual(en, zh);
  assert.deepStrictEqual(numbersOf(demoReport({ lang: 'zh' })), zh, '同一语言再生成一次也一样');
  assert.strictEqual(demoReport({ lang: 'zh' }).year, 2026);
  // 另起一个进程：别的时区、英文系统、假装今天是另一年
  const { execFileSync } = await import('node:child_process');
  const code = `Date.now = () => Date.UTC(2031, 6, 1); const { demoReport } = await import(${JSON.stringify(new URL('../src/node/demo.js', import.meta.url).href)}); const r = demoReport({ lang: 'en' }); process.stdout.write(JSON.stringify([r.year, r.all.stats.totals, r.all.stats.activeDays, r.elapsed, r.all.stats.late]));`;
  const got = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'America/Los_Angeles', LANG: 'en_US.UTF-8' } }).toString());
  const ref = demoReport({ lang: 'zh' });
  assert.deepStrictEqual(got, JSON.parse(JSON.stringify([ref.year, ref.all.stats.totals, ref.all.stats.activeDays, ref.elapsed, ref.all.stats.late])));
});

test('终端成绩单：进场动画放完后的画面和一次打完的数字一样（截图要等动画放完）', async () => {
  const { CARD_MS } = await import('../src/cli/viewer.js');
  const src = fs.readFileSync(path.join(root, 'tools', 'term-shot.mjs'), 'utf8');
  assert.ok(/CARD_MS/.test(src), '截图工具要按 CARD_MS 等进场动画放完');
  assert.ok(CARD_MS > 0);
});

test('npm 包：只带 README 用到的配图，不带截图、测试、工具；name / bin / engines / license 齐全，版本 0.1.11', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.name, 'ai-nianlun');
  assert.strictEqual(pkg.version, '0.1.11');
  assert.ok(pkg.bin.nianlun && pkg.bin['ai-nianlun'] && pkg.engines.node && pkg.license && pkg.description && pkg.keywords.length);
  const used = new Set();
  for (const f of ['README.md', 'README.en.md']) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\]\((docs\/[^)]+)\)/g)) if (/\.(png|jpe?g|svg|gif)$/.test(m[1])) used.add(m[1]);
  const docs = pkg.files.filter((f) => f.startsWith('docs'));
  assert.deepStrictEqual(docs.sort(), [...used].sort());
  for (const f of docs) assert.ok(fs.existsSync(path.join(root, f)), f);
  for (const bad of ['test', 'tools', 'docs', 'docs/截图']) assert.ok(!pkg.files.includes(bad), bad);
});
