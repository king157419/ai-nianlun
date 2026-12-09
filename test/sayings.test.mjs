// 0.1.10：口头禅改成「你在句子里反复出现的说法」，按出现在多少天里排
import test from 'node:test';
import assert from 'node:assert';
import { rankSayings, sayingOK, sayingsOf } from '../src/core/text.js';
import { addEvent, compactShard, mergeShard, newShard, pruneSay } from '../src/core/shard.js';
import { buildStats, sayingsTop } from '../src/core/stats.js';
import { catchphrase } from '../src/core/cards.js';
import { catchCard, guessOf, oneLineOf, triviaCard, triviaRows } from '../src/core/story.js';
import { makeClock } from '../src/core/time.js';
import { cleanShard, KEEP_SAY, makeBundle, mergeBundles } from '../src/node/bundle.js';
import { demoReport } from '../src/node/demo.js';
import { pageSVG } from '../src/core/page.js';
import { setLang } from '../src/core/i18n.js';

const clock = makeClock('Asia/Shanghai');
const at = (m, d, h = 10) => Date.UTC(2026, m - 1, d, h - 8);
const say = (sh, t, text, sid = 's1') => addEvent(sh, { k: 'u', t, sid, cwd: 'D:/work/小店后台', text }, clock, 2026);

test('抽片段：只看人话——代码块、行内代码、网址、路径、文件名、命令、软件自动发的话都不算；一条消息里同一个片段只算一次', () => {
  const got = sayingsOf('先别动，我想一下。再改一下代码，再改一下 `npm run build` 看看 https://example.com/a src/app.tsx D:\\work\\x.py');
  for (const s of ['先别动', '再改一下', '我想一下']) assert.ok(got.includes(s), s + ' 应当在：' + got.join(','));
  assert.strictEqual(got.filter((s) => s === '再改一下').length, 1, '一条消息里只算一次');
  for (const s of got) assert.ok(!/npm|build|example|app|tsx|work|代码/.test(s), '混进了代码、网址或技术词：' + s);
  assert.deepStrictEqual(sayingsOf('```js\nconst 再改一下 = 1\n```'), [], '代码块里的不算');
  assert.deepStrictEqual(sayingsOf('$ git commit -m "再改一下"'), [], '命令不算');
  assert.deepStrictEqual(sayingsOf('The app was quit while you were working. Please continue from where you left off.'), [], '软件替你发的续接话不算');
  // 英文：1–3 个词的短语，不分大小写；单个的普通词、技术词不算
  const en = sayingsOf('Try again, please. TRY AGAIN with the file');
  assert.ok(en.includes('try again'), en.join(','));
  assert.ok(!en.some((s) => /file|please/.test(s)), en.join(','));
});

test('过滤：虚词、技术词、继续和谢谢、纯数字、两个字的单词都不当口头禅', () => {
  for (const s of ['这个那个', '一个', '我们的', '然后再', '的话', '继续', '谢谢', '文件', '改代码', '报错了', '数据库', '直接', '好像', '123', 'the file', 'it is', 'you can', 'continue', 'thank you']) assert.ok(!sayingOK(s), s);
  for (const s of ['看一下', '先别动', '再改一下', '差不多了', '说中文', 'try again', 'let me think']) assert.ok(sayingOK(s), s);
});

test('互相包含的只留一个：长的天数和短的差不多留长的（完整说法），短的天数明显更多留短的', () => {
  const r = rankSayings([
    ['看一下', 60, 112],
    ['你看一下', 21, 26], // 少得多：留「看一下」
    ['讲一下', 24, 36],
    ['我讲一下', 22, 30], // 差不多：留「我讲一下」
    ['差不多了', 10, 12],
  ]);
  const names = r.map((x) => x[0]);
  assert.deepStrictEqual(names, ['看一下', '我讲一下', '差不多了']);
  // 天数一样看次数
  assert.deepStrictEqual(rankSayings([['先别动', 5, 6], ['再改一下', 5, 9]]).map((x) => x[0]), ['再改一下', '先别动']);
});

test('分片：只存次数和出现在哪几天；合并时天数取并集、次数相加；项目名、文件名不当口头禅；表太大按天数砍', () => {
  const a = newShard('claude');
  say(a, at(3, 1), '再改一下这个标题的颜色和字号吧');
  say(a, at(3, 1, 15), '再改一下颜色');
  say(a, at(3, 2), '先别动，再改一下');
  const b = newShard('claude');
  say(b, at(3, 2, 20), '再改一下吧', 's2');
  say(b, at(3, 5), '再改一下', 's2');
  assert.deepStrictEqual(a.say['再改一下'].length - 1, 2);
  assert.strictEqual(a.say['再改一下'][0], 3);
  // 不存原句：只有 3–6 个字的片段
  assert.ok(Object.keys(a.say).every((k) => k.length <= 6), JSON.stringify(a.say));
  assert.ok(!JSON.stringify(a.say).includes('这个标题的颜色和字号'));
  mergeShard(a, b);
  const e = a.say['再改一下'];
  assert.strictEqual(e[0], 5, '次数相加');
  assert.strictEqual(e.length - 1, 3, '3/2 两边都有，只算一天');
  // 项目名「小店后台」不当口头禅
  const c = newShard('claude');
  for (let d = 1; d <= 6; d++) say(c, at(4, d), '小店后台再改一下');
  const top = sayingsTop(c);
  assert.ok(top.length && top.every(([s]) => !s.includes('小店') && !s.includes('后台')), JSON.stringify(top));
  // 砍：按天数留前几条
  const big = {};
  for (let i = 0; i < 50; i++) big['片段' + i] = [i + 1, ...Array.from({ length: (i % 7) + 1 }, (_, k) => k)];
  const kept = pruneSay(big, 10);
  assert.strictEqual(Object.keys(kept).length, 10);
  assert.ok(Object.values(kept).every((x) => x.length - 1 >= 6), '留下的都是天数多的');
  // 读完交回去时有上限
  assert.ok(Object.keys(compactShard(c).say).length <= 6000);
});

test('导出只带天数最多的前 200 个片段；旧导出没有这份数据照样能合，口头禅退回整句短话，不报错', () => {
  const sh = newShard('claude');
  for (let i = 0; i < 260; i++) sh.say['说法' + String.fromCharCode(0x4e00 + i) + '吧'] = [1 + (i % 5), ...Array.from({ length: 1 + (i % 9) }, (_, k) => k)];
  const out = cleanShard(sh);
  assert.ok(Object.keys(out.say).length <= KEEP_SAY);
  assert.strictEqual(KEEP_SAY, 200);
  const keptMin = Math.min(...Object.values(out.say).map((x) => x.length - 1));
  const dropped = Object.keys(sh.say).filter((k) => !out.say[k]);
  assert.ok(dropped.every((k) => sh.say[k].length - 1 <= keptMin), '留的是天数多的');
  // 旧导出（0.1.9）：没有 say
  const local = { year: 2026, zone: 'Asia/Shanghai', shards: { claude: newShard('claude') } };
  for (let d = 1; d <= 6; d++) say(local.shards.claude, at(5, d), '先别动，我想一下');
  const old = makeBundle({ year: 2026, zone: 'Asia/Shanghai', shards: { codex: newShard('codex'), claude: newShard('claude') } }, { machine: { name: 'old', id: 'old1', platform: 'linux' } });
  for (const id in old.shards) delete old.shards[id].say;
  const res = mergeBundles(local, [old], { machine: { name: 'me', id: 'me1', platform: 'win32' } });
  assert.strictEqual(res.used.length, 1);
  assert.ok(local.shards.claude.say['先别动']);
  const S = buildStats(local.shards.codex, { year: 2026, clock });
  assert.deepStrictEqual(S.sayings, []);
  assert.strictEqual(catchphrase({ ...S, phrases: [['你好', 9]] }).kind, 'phrase', '没有说法时退回整句短话');
});

test('口头禅页、猜一猜：大字第一名，写「N 天里说过，一共 M 次」；第二三名同一口径、天数不多于第一名；三个选项都来自口头禅前几名，数和口头禅页一样', () => {
  for (const L of ['zh', 'en']) {
    setLang(L);
    const r = demoReport({ year: 2026, lang: L });
    const S = r.all.stats;
    const [s0, d0, n0] = S.sayings[0];
    const card = catchCard(S);
    assert.strictEqual(card.big, s0);
    assert.strictEqual(card.days, d0);
    assert.strictEqual(card.n, n0);
    assert.ok(card.line.includes(String(d0)) && card.line.includes(String(n0)), card.line);
    const rows = card.viz[0].rows;
    assert.strictEqual(rows.length, 2);
    for (const row of rows) {
      const e = S.sayings.find(([s]) => s === row.text);
      assert.ok(e && e[1] <= d0, row.text);
      assert.ok(row.v.includes(String(e[1])) && row.v.includes(String(e[2])), row.v);
    }
    const g = guessOf(S);
    assert.strictEqual(g.text, s0);
    assert.strictEqual(g.n, card.n);
    assert.strictEqual(g.days, card.days);
    const near = S.sayings.slice(0, 4).map(([s]) => s);
    for (const o of g.options) assert.ok(near.includes(o.text), o.text);
    // 存图：猜一猜写的数和口头禅页同一句
    const plain = card.line.replace(/[{}]/g, '');
    assert.ok(pageSVG(r, r.all, r.all.guess).replace(/<[^>]+>/g, '').includes(plain));
    assert.ok(pageSVG(r, r.all, card).replace(/<[^>]+>/g, '').includes(plain));
    // 第二三名不出图（存图默认不带你说过的别的话）
    for (const row of rows) assert.ok(!pageSVG(r, r.all, card).includes(row.text), row.text);
  }
  setLang('zh');
});

test('花絮「有 N 次，你只回了一句『X』」：整句短话里最多的那句，和口头禅第一名一样就换下一句；「继续」用片尾里同一个数；原话不出图；花絮不超过 6 条', () => {
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  const base = r.all.stats;
  const one = oneLineOf(base);
  assert.strictEqual(one.text, '继续');
  assert.strictEqual(one.n, base.mood.cont);
  const rows = triviaRows(base);
  assert.ok(rows.length <= 6);
  assert.ok(rows.some((x) => x.key === 'oneLine' && x.text.includes('「继续」')));
  // 和口头禅第一名一样：换下一句；太长的不算「只回了一句」
  const S2 = { ...base, sayings: [['你好呀', 9, 12]], phrases: [['你好呀', 40], ['把首页的标题改大一点', 30], ['可以了，谢谢', 20]] };
  assert.deepStrictEqual(oneLineOf(S2), { text: '可以了，谢谢', n: 20 });
  // 原话不出图
  const card = triviaCard(base);
  const svg = pageSVG(r, r.all, card);
  assert.ok(!svg.includes('只回了一句'), '原话进了存图');
  assert.ok(pageSVG(r, r.all, card, { full: true }).includes('只回了一句'));
});

test('演示数据的口头禅：中英文同一份天数和次数，前三名是「再改一下」「先别动」「差不多了」', () => {
  const zh = demoReport({ year: 2026, lang: 'zh' }).all.stats.sayings;
  const en = demoReport({ year: 2026, lang: 'en' }).all.stats.sayings;
  assert.deepStrictEqual(zh.slice(0, 3).map((x) => x[0]), ['再改一下', '先别动', '差不多了']);
  assert.deepStrictEqual(en.slice(0, 3).map((x) => x[0]), ['tweak it again', 'wait a sec', 'almost there']);
  assert.deepStrictEqual(zh.map((x) => [x[1], x[2]]), en.map((x) => [x[1], x[2]]));
});
