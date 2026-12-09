import test from 'node:test';
import { TITLES } from '../src/core/cards.js';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DICT, detectLang, setLang, tr, useLang } from '../src/core/i18n.js';
import { money, num, pct, USD_CNY_RATE } from '../src/core/fmt.js';
import { USD_CNY } from '../src/core/price.js';
import { shareText, tweetLength } from '../src/core/share.js';
import { STYLE_IDS, styledShareSVG } from '../src/core/panel.js';
import { demoReport } from '../src/node/demo.js';
import { paint, themeOf } from '../src/cli/render.js';
import { makePen } from '../src/cli/term.js';
import { buildPages, pageRows } from '../src/cli/viewer.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CJK = /[㐀-鿿　-〿！-｠]/;
const kind = (v) => (Array.isArray(v) ? 'array' : typeof v);

test('语言判断：--lang 优先，然后 LC_ALL / LC_MESSAGES / LANG，最后系统区域；zh 开头才是中文', () => {
  assert.strictEqual(detectLang({ arg: 'en', env: { LANG: 'zh_CN.UTF-8' }, locale: 'zh-CN' }), 'en');
  assert.strictEqual(detectLang({ arg: 'zh', env: { LANG: 'en_US.UTF-8' } }), 'zh');
  assert.strictEqual(detectLang({ env: { LC_ALL: 'zh_TW.UTF-8', LANG: 'en_US.UTF-8' } }), 'zh');
  assert.strictEqual(detectLang({ env: { LC_ALL: 'en_GB.UTF-8', LANG: 'zh_CN.UTF-8' } }), 'en');
  assert.strictEqual(detectLang({ env: { LC_MESSAGES: 'zh_CN.UTF-8' }, locale: 'en-US' }), 'zh');
  assert.strictEqual(detectLang({ env: { LANG: 'de_DE.UTF-8' }, locale: 'zh-CN' }), 'en');
  // C / POSIX 等于没设置，接着看系统区域
  assert.strictEqual(detectLang({ env: { LANG: 'C.UTF-8' }, locale: 'zh-CN' }), 'zh');
  assert.strictEqual(detectLang({ env: { LC_ALL: 'POSIX' }, locale: 'ja-JP' }), 'en');
  assert.strictEqual(detectLang({ env: {}, locale: 'zh-Hans-CN' }), 'zh');
  assert.strictEqual(detectLang({ env: {}, locale: 'fr-FR' }), 'en');
  assert.strictEqual(detectLang({}), 'en');
});

test('两套字典键一模一样，值的类型也一样', () => {
  const zh = Object.keys(DICT.zh).sort();
  const en = Object.keys(DICT.en).sort();
  assert.deepStrictEqual(zh.filter((k) => !en.includes(k)), [], '英文缺这些键');
  assert.deepStrictEqual(en.filter((k) => !zh.includes(k)), [], '中文缺这些键');
  for (const k of zh) assert.strictEqual(kind(DICT.zh[k]), kind(DICT.en[k]), k + ' 类型不一样');
  for (const k of ['wd.short', 'hourAxis', 'pn.tabs']) assert.strictEqual(DICT.zh[k].length, DICT.en[k].length, k);
});

test('代码里用到的每个键，两套字典里都有', () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.js$/.test(e.name)) files.push(p);
    }
  };
  walk('src');
  walk('web');
  const used = new Set();
  for (const f of files) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/\btr\('([^']+)'/g)) if (/^[\w.]*\w$/.test(m[1])) used.add(m[1]);
  // 拼出来的键
  for (const id of STYLE_IDS) used.add('st.' + id).add('st.' + id + '.note');
  for (const id of [...TITLES.map((x) => x.id), 'balance', 'light', 'steady']) used.add('t.' + id).add('q.' + id);
  for (const k of ['read', 'edit', 'run', 'other']) used.add('h.' + k);
  for (const k of ['last', 'first', 'keys']) used.add('v.hint.' + k);
  assert.ok(used.size > 150, '找到的键太少：' + used.size);
  for (const k of used) {
    assert.ok(k in DICT.zh, '中文缺 ' + k);
    assert.ok(k in DICT.en, '英文缺 ' + k);
  }
});

test('数字、百分比、钱按语言写', () => {
  setLang('zh');
  assert.strictEqual(num(12345), '1.2 万');
  assert.strictEqual(num(2.9e8), '2.9 亿');
  assert.strictEqual(num(999), '999');
  assert.strictEqual(pct(0.004), '不到 1%');
  assert.strictEqual(money(2218.4), '¥2,218');
  setLang('en');
  assert.strictEqual(num(12345), '12.3K');
  assert.strictEqual(num(123456), '123K');
  assert.strictEqual(num(2.9e8), '290M');
  assert.strictEqual(num(3.4e9), '3.4B');
  assert.strictEqual(num(9999), '9,999');
  assert.strictEqual(pct(0.004), '<1%');
  assert.strictEqual(money(2218.4), '$331');
  assert.strictEqual(money(6.7), '$1.00');
  assert.strictEqual(tr('u.days', 1), '1 day');
  assert.strictEqual(tr('u.days', '12'), '12 days');
  setLang('zh');
  assert.strictEqual(USD_CNY_RATE, USD_CNY, '汇率两处要一致');
});

test('界面里一律叫 token，不出现「令牌」', () => {
  const texts = [];
  for (const f of ['README.md', 'README.en.md']) if (fs.existsSync(path.join(ROOT, f))) texts.push(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  for (const L of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang: L });
    const books = [r.all, ...r.books];
    texts.push(JSON.stringify(books.map((b) => [b.cards, b.summary])));
    for (const b of books) {
      texts.push(shareText(r, b, { full: true }));
      for (const style of STYLE_IDS) texts.push(styledShareSVG(r, b, { style }));
    }
    texts.push(Object.values(DICT[L]).map((v) => (typeof v === 'function' ? v.toString() : JSON.stringify(v))).join('\n'));
  }
  setLang('zh');
  for (const s of texts) assert.ok(!s.includes('令牌'), '出现了「令牌」');
  assert.ok(texts.some((s) => s.includes('token')));
});

test('文字版：英文按推特算法不超过 280，中文不超过 8 行；写主力和折合费用，带上手命令', () => {
  for (const L of ['en', 'zh']) {
    const r = demoReport({ year: 2026, lang: L });
    for (const b of [r.all, ...r.books]) {
      const t = shareText(r, b);
      if (L === 'en') {
        assert.ok(tweetLength(t) <= 280, `${b.id} 太长 ${tweetLength(t)}：\n${t}`);
        assert.ok(t.includes('Get yours: npx ai-nianlun'));
        assert.ok(!CJK.test(t), b.id + ' 英文版里有中文：' + t);
      } else {
        assert.ok(t.includes('来一份你的：npx ai-nianlun'));
        assert.ok(tweetLength(t) <= 280, `${b.id} 中文也别太长 ${tweetLength(t)}`);
      }
      assert.ok(t.split('\n').length <= 8);
      // 最想晒的：主力（工具或模型）和占比、折合费用；没有图例的彩色方块不要了
      assert.ok(!/[⬜🟨🟧🟥]/u.test(t), b.id + ' 不该再有月度方块');
      assert.ok(L === 'en' ? /Mostly .+ \(\d+%\)/.test(t) : /主力 .+ \d+%/.test(t), b.id + ' 缺主力：' + t);
      if (b.stats.cost.priced && b.stats.cost.cny >= 1) assert.ok(L === 'en' ? /\$[\d,.]+ at API prices/.test(t) : /折合 ¥/.test(t), b.id + ' 缺折合费用：' + t);
    }
  }
  setLang('zh');
  assert.strictEqual(tweetLength('https://example.com/a/very/long/url'), 23);
  assert.strictEqual(tweetLength('中文'), 4);
});

test('英文版：成绩单、每一页、分享图里没有中文（演示数据的项目名、口头禅也换成英文）', () => {
  const r = demoReport({ year: 2026, lang: 'en' });
  const pen = makePen(1);
  for (const b of [r.all, ...r.books]) {
    const pages = buildPages(r, b);
    for (const style of STYLE_IDS) {
      pages.forEach((pg, k) => {
        const s = pageRows(pages, k, style, r, b, { fine: true, color: false, cols: 80, rows: 30 }).map((x) => paint(x, themeOf(b, false), pen)).join('\n');
        assert.ok(!CJK.test(s), `${b.id}/${style}/${pg.id}：${(s.match(new RegExp('.*' + CJK.source + '.*')) || [''])[0]}`);
      });
      const svg = styledShareSVG(r, b, { style });
      assert.ok(!CJK.test(svg), b.id + '/' + style + ' 分享图里有中文');
      assert.ok(svg.includes('Get yours: npx ai-nianlun'));
    }
    for (const c of b.cards) if (!c.priv) assert.ok(!CJK.test(c.kicker + c.line), b.id + '/' + c.id + '：' + c.line);
  }
  // 网页切语言：同一份报告换过来，卡片跟着换
  useLang(r, 'zh');
  assert.strictEqual(r.all.cards[0].kicker, 'AI 年轮 · 2026');
  useLang(r, 'en');
  assert.strictEqual(r.all.cards[0].kicker, 'AI Rings · 2026');
  assert.ok(r.all.mix.list.every((s) => !CJK.test(s.name)));
  setLang('zh');
});

test('命令行：--plain 按语言一次打完，没有控制字符；不写 --lang 时跟着 LANG 走', () => {
  const run = (args, env) => spawnSync(process.execPath, [path.join(ROOT, 'bin/nianlun.js'), ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, LC_ALL: '', LC_MESSAGES: '', LANG: '', ...env } });
  const en = run(['--demo', '--plain'], { LANG: 'en_US.UTF-8' });
  assert.strictEqual(en.status, 0, en.stderr);
  assert.ok(!/\x1b/.test(en.stdout) && !CJK.test(en.stdout), en.stdout);
  assert.ok(en.stdout.includes('AI Rings 2026'));
  for (const style of STYLE_IDS) {
    const zh = run(['--demo', '--plain', '--style', style], { LANG: 'zh_CN.UTF-8' });
    assert.strictEqual(zh.status, 0);
    assert.ok(!/\x1b/.test(zh.stdout));
    assert.ok(zh.stdout.includes('AI 年轮 2026') && zh.stdout.includes('条消息'), style);
  }
  const help = run(['--help', '--lang', 'en'], {});
  assert.ok(help.stdout.includes('npx ai-nianlun') && !CJK.test(help.stdout));
  const bad = run(['--nope'], { LANG: 'en_US.UTF-8' });
  assert.strictEqual(bad.status, 2);
  assert.ok(bad.stderr.includes('Unknown option'));
});

test('同一份演示数据，中英文界面算出来的数一模一样（你说了多少 token 不随语言变）', () => {
  const zh = demoReport({ year: 2026, lang: 'zh' });
  const en = demoReport({ year: 2026, lang: 'en' });
  const pick = (r) =>
    [r.all, ...r.books].map((b) => {
      const S = b.stats;
      return { id: b.id, said: S.said, uchars: S.totals.uchars, utok: S.totals.utok, u: S.totals.u, out: S.totals.out, days: S.activeDays };
    });
  assert.deepStrictEqual(pick(en), pick(zh));
  // 卡片上的比例和「你说了」也一致：中文 1:501 英文也是 1:501；两边的估算 token 数换算回来是同一个数
  const ratioOf = (r, L) => (useLang(r, L), r.all.cards.find((c) => c.id === 'versus').big);
  assert.strictEqual(ratioOf(en, 'en'), ratioOf(zh, 'zh'));
  assert.strictEqual(ratioOf(zh, 'en'), ratioOf(en, 'zh'));
  setLang('zh');
  const youZh = num(zh.all.stats.said.you);
  setLang('en');
  const youEn = num(en.all.stats.said.you);
  const back = (s) => parseFloat(s.replace(/,/g, '')) * (/万/.test(s) ? 1e4 : /K/.test(s) ? 1e3 : 1);
  assert.ok(Math.abs(back(youZh) - back(youEn)) / back(youEn) < 0.05, youZh + ' vs ' + youEn);
  setLang('zh');
});

test('叫法统一：「消息」是你发的每一条，「会话」是一次打开算一个；不再说「对话 N 次」「句」「最常在 X 点找它」', () => {
  for (const L of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang: L });
    const texts = [];
    for (const b of [r.all, ...r.books]) {
      texts.push(JSON.stringify([b.cards, b.summary]), shareText(r, b), shareText(r, b, { full: true }));
      for (const style of STYLE_IDS) texts.push(styledShareSVG(r, b, { style }));
      const pages = buildPages(r, b);
      for (const style of STYLE_IDS) pages.forEach((_, k) => texts.push(pageRows(pages, k, style, r, b, { fine: true, color: false, cols: 80, rows: 40 }).map((x) => x.segs.map((s) => s.t).join('')).join('\n')));
    }
    const all = texts.join('\n');
    if (L === 'zh') {
      assert.ok(!/对话|\d 句|句数|最常在|找它/.test(all), (all.match(/.{0,12}(对话|\d 句|句数|最常在|找它).{0,12}/) || [''])[0]);
      assert.ok(all.includes('条消息') && all.includes('个会话'));
    } else {
      // 称号名和判词是固定文案（收集册里全部列出），不算叫法
      let rest = all;
      for (const row of r.all.cards.find((c) => c.id === 'title').choices) for (const w of [row.name, row.quip]) if (w) rest = rest.split(JSON.stringify(w).slice(1, -1)).join('').split(w).join('');
      assert.ok(!/\bprompts?\b|conversation|show up most/i.test(rest), (all.match(/.{0,20}(prompts?|conversation|show up most).{0,20}/i) || [''])[0]);
      assert.ok(/\d messages/.test(all) && /\d sessions/.test(all));
    }
    // 成绩单（文字版、网页、称号卡共用）：消息在前、会话在后
    const rows = r.all.summary.rows.map((x) => x.id);
    assert.ok(rows.indexOf('msgs') === 0 && rows.indexOf('sessions') === 1, rows.join(','));
  }
  setLang('zh');
});
