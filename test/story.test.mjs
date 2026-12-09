// 0.1.6 的新页面：开场猜一猜、口头禅、那一夜回放、花絮、称号收集册、自己换称号、片尾字幕、每页存图
import test from 'node:test';
import assert from 'node:assert';
import { addEvent, mergeShard, newShard } from '../src/core/shard.js';
import { buildStats, fileDayOf } from '../src/core/stats.js';
import { dayIndex as dayIndexOf, makeClock } from '../src/core/time.js';
import { heatLevels, heatOf } from '../src/core/color.js';
import { cleanShard } from '../src/node/bundle.js';

const clock = makeClock('Asia/Shanghai');
// 北京时间 2026 年 m 月 d 日 h:mi
const at = (m, d, h, mi, s = 0) => Date.UTC(2026, m - 1, d, h - 8, mi, s);

test('那一夜：和「最晚收工」同一个时刻（一晚算到早上 6 点），往回看你最后一句和之后它动了几次手', () => {
  const sh = newShard('claude');
  const sid = 'n1';
  addEvent(sh, { k: 'u', sid, t: at(3, 1, 22, 0), text: '开始吧' }, clock, 2026);
  addEvent(sh, { k: 't', sid, t: at(3, 1, 22, 5), name: 'Read', act: 'read' }, clock, 2026); // 在最后一句之前，不算
  addEvent(sh, { k: 'u', sid, t: at(3, 1, 23, 40), text: '跑完测试再睡' }, clock, 2026);
  addEvent(sh, { k: 't', sid, t: at(3, 1, 23, 50), name: 'Edit', act: 'edit', file: 'a.js', add: 1 }, clock, 2026);
  addEvent(sh, { k: 't', sid, t: at(3, 2, 0, 30), name: 'Bash', act: 'run', cmd: 'npm test' }, clock, 2026);
  addEvent(sh, { k: 't', sid, t: at(3, 2, 1, 0), name: 'Grep', act: 'search' }, clock, 2026);
  addEvent(sh, { k: 'a', sid, t: at(3, 2, 1, 20), model: 'claude-opus-5-5', out: 10 }, clock, 2026);
  // 白天另一个会话：结束得更「早」（下午 3 点比凌晨 1 点早），不影响
  addEvent(sh, { k: 'u', sid: 'day', t: at(3, 5, 15, 0), text: '白天的活' }, clock, 2026);
  addEvent(sh, { k: 'a', sid: 'day', t: at(3, 5, 15, 30), model: 'claude-opus-5-5', out: 10 }, clock, 2026);
  const S = buildStats(sh, { year: 2026, name: 'Claude', clock });
  const N = S.lastNight;
  assert.ok(N, '应当有那一夜');
  assert.strictEqual(N.t, S.late.t, '和最晚收工是同一个时刻');
  assert.deepStrictEqual([N.h, N.min, N.luh, N.lumin], [1, 20, 23, 40]);
  assert.deepStrictEqual(N.n, { read: 1, edit: 1, run: 1, other: 0 });
  assert.strictEqual(N.tools, 3);
  // 你说完最后一句在晚 11 点到凌晨 3 点之间、它又干了半小时以上：和「睡前派单王」同一口径
  assert.strictEqual(N.ovn, true);
  assert.strictEqual(S.overnight, 1);

  // 最晚收工在白天（不在夜里）：没有那一夜
  const day = newShard('claude');
  addEvent(day, { k: 'u', sid: 'd', t: at(4, 1, 14, 0), text: '下午好' }, clock, 2026);
  addEvent(day, { k: 'a', sid: 'd', t: at(4, 1, 16, 0), model: 'x', out: 1 }, clock, 2026);
  assert.strictEqual(buildStats(day, { year: 2026, name: 'C', clock }).lastNight, null);
});

test('那一夜：分开读的两份（续接的会话）合并以后照样对得上', () => {
  const a = newShard('claude');
  const b = newShard('claude');
  addEvent(a, { k: 'u', sid: 's', t: at(5, 1, 23, 0), text: '先到这' }, clock, 2026);
  addEvent(a, { k: 'a', sid: 's', t: at(5, 1, 23, 10), model: 'x', out: 1 }, clock, 2026);
  addEvent(b, { k: 'u', sid: 's', t: at(5, 2, 0, 10), text: '再来一点' }, clock, 2026);
  addEvent(b, { k: 't', sid: 's', t: at(5, 2, 0, 20), name: 'Bash', act: 'run', cmd: 'ls' }, clock, 2026);
  addEvent(b, { k: 'a', sid: 's', t: at(5, 2, 2, 5), model: 'x', out: 1 }, clock, 2026);
  mergeShard(a, b);
  const S = buildStats(a, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.lastNight.t, S.late.t);
  assert.deepStrictEqual([S.lastNight.luh, S.lastNight.lumin, S.lastNight.h, S.lastNight.min, S.lastNight.tools], [0, 10, 2, 5, 1]);
});

test('同一个文件一天里被改几次：只存日期和路径摘要；合并相加；导出文件里不带路径', () => {
  const a = newShard('claude');
  const b = newShard('claude');
  for (let i = 0; i < 4; i++) addEvent(a, { k: 't', sid: 'x', t: at(6, 1, 10, i), name: 'Edit', act: 'edit', file: 'D:/secret/app.tsx', add: 1 }, clock, 2026);
  for (let i = 0; i < 3; i++) addEvent(b, { k: 't', sid: 'y', t: at(6, 1, 18, i), name: 'Edit', act: 'edit', file: 'D:/secret/app.tsx', add: 1 }, clock, 2026);
  addEvent(b, { k: 't', sid: 'y', t: at(6, 2, 9, 0), name: 'Edit', act: 'edit', file: 'D:/secret/app.tsx', add: 1 }, clock, 2026);
  mergeShard(a, b);
  assert.deepStrictEqual(fileDayOf(a.fday), { n: 7, key: '2026-06-01' });
  const out = JSON.stringify(cleanShard(a).fday);
  assert.ok(!/secret|app\.tsx/.test(out), out);
  // 旧版导出没有 fday：照样能合
  const old = newShard('claude');
  delete old.fday;
  const c = newShard('claude');
  delete c.fday;
  assert.doesNotThrow(() => mergeShard(c, old));
  assert.deepStrictEqual(fileDayOf(c.fday), { n: 0, key: '' });
});

// ---------- 猜一猜、称号进度、花絮：在示例数据上跑 ----------
import { demoReport } from '../src/node/demo.js';
import { guessOf, triviaRows, titleBook } from '../src/core/story.js';
import { progressText, TITLES, traits } from '../src/core/cards.js';
import { setLang } from '../src/core/i18n.js';

test('猜一猜：三个选项、答案就是口头禅、互不重复；同一份数据顺序固定；消息不到 30 条不出题', () => {
  for (const L of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang: L });
    setLang(L);
    const S = r.all.stats;
    const g = guessOf(S);
    assert.ok(g, L);
    assert.strictEqual(g.options.length, 3);
    assert.strictEqual(g.options[g.correct].text, g.text);
    assert.strictEqual(g.options[g.correct].n, g.n);
    assert.strictEqual(new Set(g.options.map((o) => o.text.toLowerCase())).size, 3, JSON.stringify(g.options));
    // 干扰项不是答案的一部分（「继续」和「继续吧」不能同时出现）
    for (const o of g.options) if (o.text !== g.text) assert.ok(!o.text.includes(g.text) && !g.text.includes(o.text), o.text);
    assert.deepStrictEqual(guessOf(S), g, '同一份数据，顺序不变');
    assert.strictEqual(r.all.guess.guess.text, g.text);
    assert.strictEqual(guessOf({ ...S, totals: { ...S.totals, u: 29 } }), null);
    assert.strictEqual(guessOf({ ...S, sayings: [], phrases: [], words: [], mood: {} }), null, '没有说得多的词，不出题');
  }
});

test('称号（数据层）：每个称号都有进度；亮的带强弱（只排序），灰的带进度；可以选的只有亮的', () => {
  setLang('zh');
  for (const x of TITLES) assert.strictEqual(typeof x.progress, 'function', x.id);
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  const S = r.all.stats;
  const t = traits(S, 339);
  for (const x of TITLES) {
    const p = x.progress(t);
    assert.ok(p && typeof p.cur === 'number' && typeof p.need === 'number', x.id);
    assert.ok(progressText(p).length > 0, x.id);
  }
  // 「继续」说了 10 次、一共 100 条消息：门槛 60 次，还差 50 次
  const cont = TITLES.find((x) => x.id === 'cont');
  assert.strictEqual(progressText(cont.progress({ ...t, contN: 10, u: 100 })), '还差 50 次');
  const rows = titleBook(S, r.all.mix, 339);
  assert.strictEqual(rows.length, TITLES.length + 1, '加上端水大师');
  for (const row of rows) {
    if (row.lit) assert.ok(row.x > 0 && row.p == null, row.id);
    else assert.ok(row.p && progressText(row.p).length > 0, row.id);
  }
  const card = r.all.cards.find((c) => c.id === 'title');
  assert.deepStrictEqual(card.choices.map((c) => c.id).sort(), rows.filter((x) => x.lit).map((x) => x.id).sort());
  assert.ok(card.choices.some((c) => c.name === '文件钉子户'));
});

test('花絮：一行一条、每条带一个数，最多 6 条；没有的数据不写', () => {
  for (const L of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang: L });
    setLang(L);
    const rows = triviaRows(r.all.stats);
    assert.ok(rows.length >= 5 && rows.length <= 6, String(rows.length));
    assert.deepStrictEqual(rows.slice(0, 2).map((x) => x.key), ['streak', 'peak'], '连续几天、几点最忙排在前面');
    for (const x of rows) assert.match(x.text, /\d/, x.text);
    const none = triviaRows({ ...r.all.stats, nightDays: 0, spawn: 0, cmdKind: {}, mood: {} });
    assert.ok(!none.some((x) => ['night', 'spawn', 'rm', 'pkg', 'why', 'sorry'].includes(x.key)));
  }
});

// ---------- 终端：猜一猜按键和翻牌、称号揭晓、片尾上滚、P 存这一页；自己换称号；存图不带隐私 ----------
import { decide } from '../src/cli/keys.js';
import { guessRows, renderCard, REVEAL, revealAt, revealMs } from '../src/cli/render.js';
import { buildPages, pageRows } from '../src/cli/viewer.js';
import { findTitle, pageSVG, privateSafe, withTitle } from '../src/core/page.js';
import { shareText } from '../src/core/share.js';
import { styledShareSVG } from '../src/core/panel.js';
import { parseArgs } from '../src/cli/main.js';
import { strWidth } from '../src/cli/term.js';

const flat = (rows) => rows.map((r) => r.segs.map((s) => s.t).join('')).join('\n');

test('终端按键：猜一猜那页 1/2/3 选一个，别的页数字不算；P 存这一页；动画放着时先跳过', () => {
  const ctx = { page: 1, total: 20, busy: false, guess: true };
  assert.deepStrictEqual(decide('2', ctx), { type: 'guess', pick: 1 });
  assert.deepStrictEqual(decide('enter', ctx), { type: 'page', to: 2 }, '不选也能往后翻');
  assert.strictEqual(decide('2', { ...ctx, guess: false }).type, 'hint');
  assert.deepStrictEqual(decide('p', ctx), { type: 'save' });
  assert.deepStrictEqual(decide('p', { ...ctx, busy: true }), { type: 'skip' });
  assert.strictEqual(decide('p', { ...ctx, brief: true }).type, 'hint');
});

test('终端猜一猜：选之前写「按 1 / 2 / 3」；翻完答案打勾、只写对没对（次数留给口头禅页）；称号揭晓放慢、判词证据后出、再按一下列出点亮的别的称号', () => {
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  const card = r.all.guess;
  const o = { iw: 62, fine: true, color: true, bg: '#1e1e1e' };
  assert.match(flat(guessRows(card, { ...o, pick: null })), /按 1 \/ 2 \/ 3/);
  const wrong = (card.guess.correct + 1) % 3;
  const done = flat(guessRows(card, { ...o, pick: wrong, t: 1 }));
  assert.ok(done.includes('其实是「' + card.guess.text + '」') && !done.includes(String(card.guess.n)) && !/×\d/.test(done), done);
  assert.ok(flat(guessRows(card, { ...o, pick: card.guess.correct, t: 1 })).includes('答对了'));
  // 翻到一半：还没写结果
  assert.ok(!/答对了|其实是/.test(flat(guessRows(card, { ...o, pick: wrong, t: 0.3 }))));
  const title = r.all.cards.find((c) => c.id === 'title');
  const early = flat(renderCard(title, r.all, r, { ...o, t: 0.2 }));
  assert.ok(early.includes('这一年，你是') && !early.includes('文 件') && !early.includes(title.quip), early);
  const end = flat(renderCard(title, r.all, r, { ...o, t: 1 }));
  assert.ok(end.includes('文 件 钉 子 户') && end.includes(title.quip));
  // 节奏：停 1.5–2 秒，一个字 250–350 毫秒；称号刚打完时判词还没出来，再过一会儿判词出来、证据还没出来
  assert.ok(REVEAL.pause >= 1500 && REVEAL.pause <= 2000 && REVEAL.per >= 250 && REVEAL.per <= 350);
  const n = [...title.big].length;
  const total = revealMs(n);
  const at = (ms) => renderCard(title, r.all, r, { ...o, t: ms / total });
  const typed = at(REVEAL.pause + n * REVEAL.per + 50);
  assert.ok(flat(typed).includes('文 件 钉 子 户') && !flat(typed).includes(title.quip), flat(typed));
  const half = revealAt(n, REVEAL.pause + n * REVEAL.per + REVEAL.gap + REVEAL.fade);
  assert.ok(half.quip === 1 && half.proof < 1);
  // 揭晓完再按一下：「你还点亮了这 N 个」，只列点亮的，不写还差多少
  const others = title.choices.filter((c) => c.id !== title.tid);
  const more = flat(renderCard(title, r.all, r, { ...o, more: true }));
  assert.ok(more.includes('你还点亮了这 ' + others.length + ' 个') && others.every((c) => more.includes(c.name)) && !/还差|继续复读机/.test(more), more);
  assert.ok(!flat(renderCard(title, r.all, r, { ...o, more: true, t: 0.5 })).includes('你还点亮了'), '揭晓没放完时不列');
  // 片尾字幕放到一半：整段在下面（前面垫着空行）
  const pages = buildPages(r, r.all);
  const k = pages.findIndex((p) => p.fx === 'credits');
  const mid = pageRows(pages, k, 'minimal', r, r.all, { fine: true, color: true, cols: 80, rows: 24, t: 0.3, fx: true });
  const fin = pageRows(pages, k, 'minimal', r, r.all, { fine: true, color: true, cols: 80, rows: 24 });
  assert.ok(mid.length > fin.length);
});

test('自己换称号：只能换成点亮的；称号页、成绩单、文字版、分享图都跟着换；原来那本不动', () => {
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  const b = r.all;
  assert.strictEqual(findTitle(b, 'GIT'), findTitle(b, 'git push 武士'));
  assert.strictEqual(withTitle(b, 'cont'), null, '继续复读机没点亮');
  assert.strictEqual(withTitle(b, '不存在'), null);
  const nb = withTitle(b, 'git');
  assert.strictEqual(nb.title.name, 'git push 武士');
  assert.strictEqual(nb.cards.find((c) => c.id === 'title').big, 'git push 武士');
  assert.strictEqual(nb.summary.rows.find((x) => x.id === 'title').v, 'git push 武士');
  assert.ok(shareText(r, nb).includes('git push 武士'));
  assert.ok(styledShareSVG(r, nb, { style: 'detailed' }).includes('git push 武士'));
  assert.ok(styledShareSVG(r, nb, { style: 'minimal' }).includes('git push 武士'));
  assert.strictEqual(b.title.name, '文件钉子户', '原来那本不动');
  assert.strictEqual(parseArgs(['story', '--title', 'git']).title, 'git');
});

test('存这一页：项目名、文件名、你说过的别的话不出图；口头禅那一个词照写；底下写「AI 年轮 · npx ai-nianlun」', () => {
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  const b = r.all;
  const S = b.stats;
  const secrets = [...S.projects.map((p) => p.name), ...(S.files || []).map((f) => f.name)].filter((x) => x && x.length > 2);
  assert.ok(secrets.length >= 3);
  const g = b.guess.guess;
  const others = g.options.filter((x, i) => i !== g.correct).map((x) => x.text);
  for (const card of [b.guess, ...b.cards]) {
    const svg = pageSVG(r, b, card);
    for (const s of secrets) assert.ok(!svg.includes(s), card.id + ' 带了 ' + s);
    for (const s of others) if (s.length > 3) assert.ok(!svg.includes(s), card.id + ' 带了你说过的话 ' + s);
    assert.ok(svg.includes('AI 年轮 · npx ai-nianlun'), card.id);
  }
  assert.ok(pageSVG(r, b, b.guess).includes(g.text), '口头禅照写');
  assert.ok(pageSVG(r, b, b.cards.find((c) => c.id === 'catch')).includes(g.text));
  // full：要带才带
  const proj = b.cards.find((c) => c.id === 'projects');
  assert.ok(pageSVG(r, b, proj, { full: true }).includes(S.projects[0].name));
  assert.strictEqual(privateSafe(proj, b).big, '6 个项目');
});

test('花絮：一天改同一个文件的次数和「砸得最狠的文件」大数一样时不写这条（同一个数不出现两次）', () => {
  const S = demoReport({ year: 2026 }).all.stats;
  const n = S.topFiles[0].n;
  assert.ok(!triviaRows({ ...S, fileDay: { n, key: '2026-06-01' } }).some((r) => r.key === 'fileDay'));
  assert.ok(triviaRows({ ...S, fileDay: { n: n + 1, key: '2026-06-01' }, streak: {}, hours: [] }).some((r) => r.key === 'fileDay'));
});

// 0.1.8：口头禅页第二三名、猜一猜的另两个选项和第一名同一种（整句短话 / 常用词不混排），次数不超过第一名
import { catchCard } from '../src/core/story.js';
import { catchphrase } from '../src/core/cards.js';

test('口头禅（旧数据退回整句短话）：整句短话次数比常用词少时，第二三名也只从整句短话里挑，不混进「文件」「项目」这种常用词，次数不超过第一名', () => {
  setLang('zh');
  const base = demoReport({ year: 2026, lang: 'zh' }).all.stats;
  const S = {
    ...base,
    sayings: [], // 0.1.10 以前的数据：没有说法，退回整句短话
    phrases: [['你好', 204], ['继续', 98], ['try again', 35], ['说中文', 23], ['再试试', 5]],
    words: [['继续', 260], ['文件', 259], ['项目', 240], ['模型', 140]],
  };
  const cp = catchphrase(S);
  assert.deepStrictEqual([cp.text, cp.n, cp.kind], ['你好', 204, 'phrase']);
  const card = catchCard(S);
  assert.strictEqual(card.big, '你好');
  const rows = card.viz[0].rows;
  assert.deepStrictEqual(rows.map((r) => [r.text, r.n]), [['继续', '98'], ['try again', '35']]);
  for (const r of rows) assert.ok(+r.n.replace(/,/g, '') <= cp.n, r.text);
  for (const w of ['文件', '项目', '模型']) assert.ok(!rows.some((r) => r.text === w), '混进了常用词 ' + w);
  // 猜一猜：三个选项都是整句短话，答案次数最多，翻牌后的次数和口头禅页一样
  const g = guessOf(S);
  assert.strictEqual(g.text, '你好');
  assert.strictEqual(g.n, cp.n);
  assert.strictEqual(card.n, g.n);
  const phrases = new Set(S.phrases.map(([s]) => s));
  for (const o of g.options) assert.ok(phrases.has(o.text) || o.n === 0, '选项不是整句短话：' + o.text);
  for (const o of g.options) assert.ok(o.n <= g.n, o.text + ' 比答案还多');
  assert.ok(!g.options.some((o) => ['文件', '项目', '模型'].includes(o.text)));
  // 整句短话不够两个：补常见词（次数 0），也不拿常用词凑
  const thin = guessOf({ ...S, phrases: [['你好', 204]] });
  assert.ok(thin.options.every((o) => o.text === '你好' || o.n === 0), JSON.stringify(thin.options));
});

test('口头禅退回到常用词时：第二三名、猜一猜也只用常用词', () => {
  setLang('zh');
  const base = demoReport({ year: 2026, lang: 'zh' }).all.stats;
  const S = { ...base, sayings: [], phrases: [['你好', 20], ['好的', 8]], words: [['文件', 259], ['项目', 240], ['模型', 140]] };
  const cp = catchphrase(S);
  assert.deepStrictEqual([cp.text, cp.kind], ['文件', 'word']);
  assert.deepStrictEqual(catchCard(S).viz[0].rows.map((r) => r.text), ['项目', '模型']);
  const g = guessOf(S);
  for (const o of g.options) assert.ok(['文件', '项目', '模型'].includes(o.text) || o.n === 0, o.text);
});

// 0.1.9：最忙那天写「一共忙了多久」——和会话时长同一个口径：每个会话里隔不到 5 分钟的动静连成段，按 1 分钟一格取并集（几个窗口同时开只算一次），
// 再写第一条、最后一条动静的钟点；不再写「那天最长的会话」（续接的会话的干活时长是所有天加起来的）
import { buildCards, dayBusy } from '../src/core/cards.js';
import { busyMs, orBusy } from '../src/core/shard.js';
import { auditReport } from '../tools/audit-numbers.mjs';
import { mergeBundles, makeBundle } from '../src/node/bundle.js';

// 3/16 这一天：两个窗口同时开着（9:00–10:00 每 2 分钟一条），下午一个窗口（14:00–14:30）；
// 外加一个续接的会话：3/1 开头，3/16 晚上又接着聊了几句（它的干活时长大半在 3/1）
function busyDay() {
  const sh = newShard('claude');
  for (let m = 0; m <= 60; m += 2) {
    addEvent(sh, { k: m % 4 ? 'a' : 'u', sid: 'w1', t: at(3, 16, 9, 0) + m * 60000, text: '第 ' + m + ' 句', model: 'x', out: 1 }, clock, 2026);
    addEvent(sh, { k: m % 4 ? 'u' : 't', sid: 'w2', t: at(3, 16, 9, 0) + m * 60000 + 30000, text: '另一个窗口', name: 'Read', act: 'read' }, clock, 2026);
  }
  for (let m = 0; m <= 30; m += 3) addEvent(sh, { k: 'u', sid: 'w3', t: at(3, 16, 14, 0) + m * 60000, text: '下午 ' + m }, clock, 2026);
  for (let m = 0; m < 240; m += 2) addEvent(sh, { k: 'a', sid: 'old', t: at(3, 1, 8, 0) + m * 60000, model: 'x', out: 1 }, clock, 2026);
  addEvent(sh, { k: 'u', sid: 'old', t: at(3, 1, 8, 0), text: '开头' }, clock, 2026);
  addEvent(sh, { k: 'u', sid: 'old', t: at(3, 16, 22, 40), text: '接着上次的' }, clock, 2026);
  addEvent(sh, { k: 'a', sid: 'old', t: at(3, 16, 22, 43), model: 'x', out: 1 }, clock, 2026);
  // 再来一天，凑够三天（不到三天的不出卡片）
  addEvent(sh, { k: 'u', sid: 'mid', t: at(3, 10, 15, 0), text: '随便问问' }, clock, 2026);
  addEvent(sh, { k: 'a', sid: 'mid', t: at(3, 10, 15, 1), model: 'x', out: 1 }, clock, 2026);
  return sh;
}

test('最忙那天一共忙了多久：多窗口并行不重复算，续接会话只算当天的动静；中英一套，卡片上不再写最长那个会话', () => {
  const sh = busyDay();
  // 9:00–10:00 两个窗口 → 60 格（各自 9:00 到 10:00 这一段，重叠只算一次）；14:00–14:30 → 30 格；
  // 22:40（离上次隔了半个月，新的一段）、22:43 → 3 格
  assert.deepStrictEqual(sh.days['2026-03-16'].bm, [540, 600, 840, 870, 1360, 1363]);
  assert.strictEqual(busyMs(sh.days['2026-03-16'].bm), (60 + 30 + 3) * 60000);
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.busiest.key, '2026-03-16');
  assert.strictEqual(S.busiest.busy, 93 * 60000);
  assert.ok(S.busiest.busy >= S.busiest.soloMax && S.busiest.soloMax >= 59 * 60000, '不短于当天任意一个会话（每段扣 1 格）');
  assert.ok(!('ses' in S.busiest));
  setLang('zh');
  let rows = buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;
  assert.deepStrictEqual(rows.find((r) => r[0] === '一共忙了'), ['一共忙了', '1.6 小时（同时开几个窗口只算一次）']);
  // 中间最长的空档：14:30 那条收尾（14:00–14:30 这段忙完）到 22:40 那条，8.2 小时，钟点不再都是 5 的倍数；写了空档就不写开工到收工
  assert.deepStrictEqual(rows.find((r) => r[0] === '中间最长歇了'), ['中间最长歇了', '8.2 小时（下午 2:30 → 深夜 10:40）']);
  assert.ok(!rows.some((r) => r[0] === '开工到收工'), JSON.stringify(rows));
  assert.ok(!rows.some((r) => /最长那个|前后多久/.test(r[0])), JSON.stringify(rows));
  setLang('en');
  rows = buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;
  assert.deepStrictEqual(rows.find((r) => r[0] === 'Busy time'), ['Busy time', '1.6 hours (parallel chats counted once)']);
  assert.deepStrictEqual(rows.find((r) => r[0] === 'Longest break'), ['Longest break', '8.2 hours (2:30 PM → 10:40 PM)']);
  setLang('zh');
});

test('忙碌格子：合并取并集（同一份并两次不翻倍）；旧版导出没有格子时那一行不写、不报错；多机合并也取并集', () => {
  assert.deepStrictEqual(orBusy([0, 5, 20, 30], [5, 8, 25, 40, 50, 51]), [0, 8, 20, 40, 50, 51]);
  assert.strictEqual(orBusy([0, 5], undefined), null);
  assert.strictEqual(orBusy([0, 5], '8' + '0'.repeat(71)), null, '0.1.9 试过的 5 分钟格子不认');
  const a = busyDay();
  const twice = newShard('all');
  mergeShard(twice, JSON.parse(JSON.stringify(a)));
  mergeShard(twice, JSON.parse(JSON.stringify(a)));
  assert.deepStrictEqual(twice.days['2026-03-16'].bm, a.days['2026-03-16'].bm, '并集，不翻倍');
  // 导出带着格子
  assert.deepStrictEqual(cleanShard(a).days['2026-03-16'].bm, a.days['2026-03-16'].bm);
  // 另一台机器同一天晚上 8 点忙了一会：并进来后多出这几格
  const other = newShard('claude');
  for (let m = 0; m <= 20; m += 2) addEvent(other, { k: 'u', sid: 'pc', t: at(3, 16, 20, 0) + m * 60000, text: '另一台' }, clock, 2026);
  const local = { year: 2026, zone: 'Asia/Shanghai', shards: { claude: busyDay() } };
  const PCM = { name: 'PC', id: 'pc1', platform: 'win32' };
  mergeBundles(local, [makeBundle({ year: 2026, zone: 'Asia/Shanghai', shards: { claude: other } }, { machine: PCM })], { machine: { name: 'me', id: 'me', platform: 'win32' } });
  assert.strictEqual(busyMs(local.shards.claude.days['2026-03-16'].bm), (93 + 20) * 60000);
  // 旧版导出（0.1.8 没有格子；0.1.9 试过的 5 分钟格子 b 也不认）：并进来以后那天不知道忙了几格，卡片上不写这一行，开工到收工照写
  const old = cleanShard(other);
  for (const k in old.days) {
    delete old.days[k].bm;
    old.days[k].b = 'f'.repeat(72);
  }
  const mine = busyDay();
  mergeShard(mine, old);
  assert.ok(!('bm' in mine.days['2026-03-16']) && !('b' in mine.days['2026-03-16']));
  const S = buildStats(mine, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.busiest.busy, null);
  setLang('zh');
  const rows = buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;
  assert.ok(!rows.some((r) => r[0] === '一共忙了'), JSON.stringify(rows));
  assert.ok(rows.some((r) => r[0] === '开工到收工'));
  assert.strictEqual(dayBusy(S.busiest, clock).hrs, '');
  // 全年时长也退回各会话相加，不报错
  assert.strictEqual(S.calBusy, null);
  assert.strictEqual(S.totals.activeMs, S.totals.sesMs);
});

test('数字自查：最忙那天的忙碌时长写错、或者还在写最长那个会话，都能抓到', () => {
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  assert.deepStrictEqual(auditReport(r, 'zh'), []);
  const b = r.books.find((x) => x.id === 'claude');
  assert.ok(b.stats.busiest.busy > 0 && b.stats.busiest.busy <= 24 * 3600000);
  const facts = b.cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts');
  const i = facts.rows.findIndex((x) => x[0] === '一共忙了');
  assert.ok(i >= 0, JSON.stringify(facts.rows));
  facts.rows[i] = [facts.rows[i][0], '2.9 小时（同时开几个窗口只算一次）'];
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('claude') && p.includes('一共忙了')), '没抓到忙碌时长写错');
  facts.rows.push(['最长那个会话', '上午 11:22 → 次日上午 9:08']);
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('最长的会话')), '没抓到还在写最长那个会话');
  // 数据本身不合理也抓：忙碌时长比当天一个会话还短
  b.stats.busiest.soloMax = b.stats.busiest.busy + 60000;
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('比当天一个会话')));
});
// 0.1.9：门槛全部关掉（用户：知道了门槛就没意思了）。称号揭晓页、「你还点亮了这几个」只列名字，按强弱排但不写依据；
// 终端、文字版、分享图、存这一页、网页用到的数据和网页脚本里都不出现「门槛」/ threshold / 「the bar」，称号相关的字里也不写倍数
import fs from 'node:fs';
import { textsOf } from '../tools/audit-numbers.mjs';
import { DICT } from '../src/core/i18n.js';

const NO_BAR = /门槛|threshold|\bthe bar\b|\bBar \d|超过.{0,4}倍/i;
const NO_TIMES = /倍|×\s?\d|\d(\.\d)?×/;

test('门槛关掉：终端、文字版、分享图、存这一页里没有门槛和倍数；「你还点亮了这几个」只列名字，按强弱排', () => {
  for (const L of ['zh', 'en']) {
    setLang(L);
    const r = demoReport({ year: 2026, lang: L });
    setLang(L);
    assert.strictEqual(r.all.title.id, 'nail', '演示的年度称号还是文件钉子户');
    for (const book of [r.all, ...r.books]) {
      const texts = textsOf(r, book);
      for (const [where, text] of Object.entries(texts)) assert.ok(!NO_BAR.test(text), `${L} ${book.id} ${where}：${(text.match(NO_BAR) || [])[0]}`);
      const tc = book.cards.find((c) => c.id === 'title');
      if (!tc) continue;
      // 称号页（揭晓完、再按一下）和每个可以换的称号：不写倍数
      const end = flat(renderCard(tc, book, r, { iw: 62, fine: true, color: true, bg: '#1e1e1e', t: 1 }));
      const more = flat(renderCard(tc, book, r, { iw: 62, fine: true, color: true, bg: '#1e1e1e', more: true }));
      // 证据句（事实，比如「是平常一天的 6 倍」）照旧保留，别的地方不写倍数
      const proof = String(tc.line || '').replace(/[{}]/g, '');
      for (const t of [end, more]) assert.ok(!NO_TIMES.test(t.replace(proof, '')) && !NO_BAR.test(t), `${L} ${book.id}\n${t}`);
      // 网页拿到的数据：称号卡和每个点亮的称号只带名字、判词、证据
      for (const c of tc.choices || []) {
        assert.deepStrictEqual(Object.keys(c).sort(), ['id', 'name', 'proof', 'quip'], c.id);
      }
      assert.ok(!('bar' in tc), 'title.bar 不该再有');
      // 存这一页（称号页）
      const svg = pageSVG(r, book, tc);
      assert.ok(!NO_BAR.test(svg), `${L} ${book.id} 存这一页`);
    }
    // 「你还点亮了这几个」：每个名字都在，按强弱从强到弱（数据层的 x），一个依据都不写
    const tc = r.all.cards.find((c) => c.id === 'title');
    const others = tc.choices.filter((c) => c.id !== tc.tid);
    const more = flat(renderCard(tc, r.all, r, { iw: 62, fine: true, color: true, bg: '#1e1e1e', more: true }));
    for (const c of others) assert.ok(more.includes(c.name), c.name + '\n' + more);
    const xs = titleBook(r.all.stats, r.all.mix, r.elapsed).filter((x) => x.lit && x.id !== tc.tid);
    const order = [...xs].sort((a, b) => b.x - a.x).map((x) => x.id);
    assert.deepStrictEqual(others.map((c) => c.id), order, '按强弱排');
    // 换称号：称号页照样只写名字、判词、证据
    const nb = withTitle(r.all, others[0].id);
    assert.ok(!('bar' in nb.cards.find((c) => c.id === 'title')) || !nb.cards.find((c) => c.id === 'title').bar);
  }
  setLang('zh');
});

test('门槛关掉：网页脚本和界面文案字典里没有门槛 / threshold / 「the bar」（正常文案里的「平常一周的几倍」不算）', () => {
  const root = new URL('../', import.meta.url);
  for (const f of ['web/album.js', 'web/app.js', 'web/dom.js', 'web/album.css', 'web/style.css']) {
    const src = fs.readFileSync(new URL(f, root), 'utf8');
    assert.ok(!/门槛|threshold|tbar/i.test(src), f);
  }
  for (const L of ['zh', 'en'])
    for (const [k, v] of Object.entries(DICT[L])) {
      const s = typeof v === 'function' ? v.toString() : JSON.stringify(v);
      // pw.* / pg.* 是数据层的进度说法（界面上不用），README 的称号规则表不在这里
      if (/^(pg|pw)\./.test(k)) continue;
      assert.ok(!NO_BAR.test(s), `${L} ${k}：${s}`);
    }
  // 正常文案不误伤：最忙那天「平常一周的 3.3 倍」照旧写
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  const heat = flat(renderCard(r.all.cards.find((c) => c.id === 'heat'), r.all, r, { iw: 62, fine: true, color: true, bg: '#1e1e1e' }));
  assert.match(heat, /平常一周的 [\d.]+ 倍/);
});

test('最忙那天没有像样的空档（全天都在忙、跨了零点）：写第一条、最后一条动静的钟点，不再写「前一晚连着干过来 / 一直干过了零点」；按天照旧零点分', () => {
  const sh = newShard('claude');
  // 3/19 深夜一直干到 3/20 凌晨；3/20 全天很忙，一直干过零点到 3/21 凌晨
  for (let m = 0; m < 60; m += 2) addEvent(sh, { k: 'u', sid: 'n1', t: at(3, 19, 23, 0) + m * 60000, text: '夜里 ' + m }, clock, 2026);
  // 一个会话 3 分钟一条从 0:00 干到 23:57，接着 0:01 又来一条（隔不到 5 分钟）：23:57 → 0:01 这段拆到两天
  for (let m = 0; m < 24 * 60; m += 3) addEvent(sh, { k: m % 2 ? 'a' : 'u', sid: 'd', t: at(3, 20, 0, 0) + m * 60000 + 20000, text: '白天', model: 'x', out: 1 }, clock, 2026);
  for (let m = 0; m < 30; m += 2) addEvent(sh, { k: 'u', sid: 'd', t: at(3, 21, 0, 1) + m * 60000, text: '过零点' }, clock, 2026);
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.busiest.key, '2026-03-20');
  assert.ok(!('carryIn' in S.busiest) && !('carryOut' in S.busiest));
  assert.strictEqual(S.busiest.busy, 24 * 3600000, '全天每一格都在忙，正好 24 小时，不会更多');
  assert.strictEqual(S.busiest.gap, null);
  assert.deepStrictEqual(sh.days['2026-03-21'].bm.slice(0, 2), [0, 29], '过零点那一段：新的一天从 0 点那格算起');
  setLang('zh');
  let rows = buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;
  assert.deepStrictEqual(rows.find((r) => r[0] === '开工到收工'), ['开工到收工', '凌晨 0:00 → 深夜 11:57']);
  assert.deepStrictEqual(rows.find((r) => r[0] === '一共忙了'), ['一共忙了', '24 小时（同时开几个窗口只算一次）']);
  assert.ok(!rows.some((r) => r[0] === '中间最长歇了'));
  assert.ok(!JSON.stringify(rows).includes('前一晚') && !JSON.stringify(rows).includes('过了零点'));
  setLang('en');
  rows = buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;
  assert.deepStrictEqual(rows.find((r) => r[0] === 'First to last'), ['First to last', '12:00 AM → 11:57 PM']);
  setLang('zh');
});

test('中间的空档不到 1 小时不算歇：写开工到收工；刚好 1 小时就写歇了多久', () => {
  const day = (gapMin) => {
    const sh = newShard('claude');
    for (let m = 0; m <= 60; m += 2) addEvent(sh, { k: 'u', sid: 'a', t: at(3, 12, 9, 0) + m * 60000, text: '上午 ' + m }, clock, 2026);
    // 9:00–10:00 这段到 10:00 那条收尾，再隔 gapMin 分钟开始下一段
    for (let m = 0; m <= 30; m += 2) addEvent(sh, { k: 'u', sid: 'b', t: at(3, 12, 10, 0) + (gapMin + m) * 60000, text: '接着 ' + m }, clock, 2026);
    for (const d of [3, 4]) addEvent(sh, { k: 'u', sid: 'x' + d, t: at(3, d, 15, 0), text: '随便问问' }, clock, 2026);
    return buildStats(sh, { year: 2026, name: 'C', clock });
  };
  setLang('zh');
  const facts = (S) => buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;
  const short = facts(day(59));
  assert.ok(!short.some((r) => r[0] === '中间最长歇了') && short.find((r) => r[0] === '开工到收工')[1] === '上午 9:00 → 上午 11:29', JSON.stringify(short));
  const hour = facts(day(60));
  assert.deepStrictEqual(hour.find((r) => r[0] === '中间最长歇了'), ['中间最长歇了', '1 小时（上午 10:00 → 上午 11:00）']);
  // 钟点按 1 分钟一格，不再凑成 5 的倍数
  assert.deepStrictEqual(facts(day(73)).find((r) => r[0] === '中间最长歇了'), ['中间最长歇了', '1.2 小时（上午 10:00 → 上午 11:13）']);
});

test('全年一共忙了多久按格子取并集：两个窗口同时开着只算一次，等于各天之和；开场白、成绩单、片尾彩蛋同一个数；数字自查能抓到写错的', () => {
  const sh = busyDay();
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  // 3/16 93 格；3/1 8:00–11:58 每 2 分钟一条 → 238 格；3/10 15:00、15:01 → 1 格
  assert.strictEqual(S.totals.activeMs, (93 + 238 + 1) * 60000);
  assert.strictEqual(S.calBusy.reduce((x, y) => x + y, 0) * 60000, S.totals.activeMs);
  assert.ok(S.totals.activeMs <= S.activeDays * 24 * 3600000);
  // 按会话相加时两个并行窗口各算一遍：比并集多；并集不超过所有会话干活时长相加 + 余量
  assert.ok(S.totals.sesMs > S.totals.activeMs, S.totals.sesMs + ' ' + S.totals.activeMs);
  assert.ok(S.totals.activeMs <= S.busyCap);
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  const T = r.all.stats.totals;
  assert.strictEqual(T.activeMs, r.all.stats.calBusy.reduce((x, y) => x + y, 0) * 60000);
  assert.ok(T.activeMs <= r.books.reduce((x, b) => x + b.stats.totals.activeMs, 0), '聚合版不多于各家相加');
  const h = String(Math.round(T.activeMs / 3600000));
  assert.ok(r.all.opening.includes('{' + h + '}'), r.all.opening);
  assert.ok(r.all.summary.rows.find((x) => x.id === 'sessions').v.endsWith(h + ' 小时'));
  assert.ok(JSON.stringify(r.all.cards.find((c) => c.id === 'credits')).includes('片长 ' + h + ' 小时'));
  assert.deepStrictEqual(auditReport(r, 'zh'), []);
  r.all.summary.rows.find((x) => x.id === 'sessions').v = '600 个 · 999 小时';
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('全年小时') && p.includes('999')), '没抓到成绩单上的小时数写错');
  r.all.stats.totals.activeMs += 3600000;
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('不等于各天忙碌时长之和')), '没抓到全年时长不等于各天之和');
});

test('忙碌格子和会话时长同一个口径：孤立一条记 1 格，没有并行时全年≈各会话相加；数字自查能抓到并集比各会话相加还多', () => {
  const sh = newShard('claude');
  // 3/2 孤立的两条（隔 20 分钟）→ 各 1 格；3/3 一个会话 4 分钟一条从 10:00:30 到 11:00:30 → 60 格，干活时长正好 60 分钟
  addEvent(sh, { k: 'u', sid: 's1', t: at(3, 2, 9, 0) + 15000, text: '一句' }, clock, 2026);
  addEvent(sh, { k: 'u', sid: 's1', t: at(3, 2, 9, 20) + 45000, text: '又一句' }, clock, 2026);
  for (let m = 0; m <= 60; m += 4) addEvent(sh, { k: 'u', sid: 's2', t: at(3, 3, 10, 0) + m * 60000 + 30000, text: '第 ' + m }, clock, 2026);
  addEvent(sh, { k: 'u', sid: 's3', t: at(3, 4, 15, 0), text: '随便问问' }, clock, 2026);
  assert.deepStrictEqual(sh.days['2026-03-02'].bm, [540, 541, 560, 561]);
  assert.strictEqual(sh.sessions.s1.runs, 2);
  assert.strictEqual(busyMs(sh.days['2026-03-03'].bm), 60 * 60000);
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.totals.activeMs, (2 + 60 + 1) * 60000);
  assert.ok(S.totals.activeMs >= S.totals.sesMs && S.totals.activeMs <= S.busyCap, '没有并行：并集贴着各会话相加，只多孤立那几格');
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  assert.ok(r.all.stats.busyCap >= r.all.stats.totals.activeMs);
  r.all.stats.busyCap = r.all.stats.totals.activeMs - 60000;
  assert.ok(auditReport(r, 'zh').some((p) => p.startsWith('all') && p.includes('比各会话干活时长相加')), '没抓到并集比各会话相加还多');
});

test('你说 vs 它回：上千的比例中间那句和大字一样带千分位逗号', () => {
  const sh = busyDay();
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  S.said = { you: 1000, it: 2525158, ratio: 2525.16, youTok: 1000 };
  for (const L of ['zh', 'en']) {
    setLang(L);
    const vs = buildCards(S, { clock }).cards.find((c) => c.id === 'versus');
    assert.strictEqual(vs.big, '1:2,525');
    assert.ok(vs.line.includes('2,525') && !vs.line.includes('2525'), vs.line);
  }
  setLang('zh');
});

// 最忙的一天按「你发的消息」挑：子代理跑了一整天（回复、动手几千次）、你只说了几句的那天不算最忙；
// 热力图深浅也按你发的条数分档，最忙那天是最深的一档。整本没有你的消息记录（只记得下回复），才退回按回复挑
test('最忙的一天按你发的消息挑，子代理的动静不参与；没有你的消息记录才按回复挑', () => {
  const sh = newShard('claude');
  // 3/2：你说 3 句，派出去的子代理回了 2000 次、动手 3000 次
  for (let m = 0; m < 3; m++) addEvent(sh, { k: 'u', sid: 's', t: at(3, 2, 9, m), text: '派活 ' + m }, clock, 2026);
  for (let m = 0; m < 2000; m++) addEvent(sh, { k: 'a', sid: 'sub', sub: true, t: at(3, 2, 10, 0) + m * 10000, model: 'x', out: 1 }, clock, 2026);
  for (let m = 0; m < 3000; m++) addEvent(sh, { k: 't', sid: 'sub', sub: true, t: at(3, 2, 10, 0) + m * 6000, name: 'Read', act: 'read' }, clock, 2026);
  // 3/5：你说了 20 句；3/8、3/9 各 20 句，3/9 忙得更久（一样多看忙了几分钟）
  for (let m = 0; m < 20; m++) addEvent(sh, { k: 'u', sid: 'a', t: at(3, 5, 14, m), text: '第 ' + m + ' 句' }, clock, 2026);
  for (let m = 0; m < 20; m++) addEvent(sh, { k: 'u', sid: 'b', t: at(3, 8, 14, 0) + m * 30000, text: '快问 ' + m }, clock, 2026);
  for (let m = 0; m < 20; m++) addEvent(sh, { k: 'u', sid: 'c', t: at(3, 9, 14, m * 4), text: '慢问 ' + m }, clock, 2026);
  // 再来几天零星说一两句、五六句的（热力图分档要有高有低）
  for (const [d, n] of [[11, 1], [12, 2], [13, 5], [14, 6], [15, 1], [16, 2]]) for (let m = 0; m < n; m++) addEvent(sh, { k: 'u', sid: 'z' + d, t: at(3, d, 9, m), text: '零星 ' + m }, clock, 2026);
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.busiest.key, '2026-03-09');
  assert.strictEqual(S.busiest.u, 20);
  assert.ok(S.cal[dayIndexOf('2026-03-02')] > S.cal[dayIndexOf('2026-03-09')], '动静上 3/2 最大，但不按它挑');
  const lv = heatLevels(heatOf(S));
  assert.strictEqual(lv[dayIndexOf('2026-03-09')], Math.max(...lv));
  assert.ok(lv[dayIndexOf('2026-03-02')] < lv[dayIndexOf('2026-03-09')], '热力图上子代理那天不是最深');
  // 只记得下回复的来源：按回复挑
  const sa = newShard('chatgpt');
  for (let m = 0; m < 3; m++) addEvent(sa, { k: 'a', sid: 'x', t: at(4, 1, 9, m), model: 'x', out: 1 }, clock, 2026);
  for (let m = 0; m < 9; m++) addEvent(sa, { k: 'a', sid: 'y', t: at(4, 3, 9, m), model: 'x', out: 1 }, clock, 2026);
  const A = buildStats(sa, { year: 2026, name: 'G', clock });
  assert.strictEqual(A.busiest.key, '2026-04-03');
  assert.strictEqual(A.busiest.u, 0);
});

// 最忙那天主要是从输入历史找回来的（详细记录已被清掉，只剩你说的话、没有回复）：照样显示这一天和消息数，
// 但不写「一共忙了」「中间最长歇了」（会严重偏短），换一句直白的说明；全年忙碌时长照旧把那天的格子算进去，不重复算
import os from 'node:os';
import path from 'node:path';
import claudeSrc from '../src/sources/claude.js';
import { lostDay } from '../src/core/stats.js';

// busyDay() 再加一天 3/20：60 句都是从输入历史找回来的，每 3 分钟一句、中间歇了两小时
function lostYear(hist = 60, live = 0) {
  const sh = busyDay();
  for (let m = 0; m < hist; m++) addEvent(sh, { k: 'u', sid: 'h', t: at(3, 20, 9, 0) + m * 3 * 60000 + (m >= 20 ? 2 * 3600000 : 0), text: '找回 ' + m, hist: 1 }, clock, 2026);
  for (let m = 0; m < live; m++) {
    addEvent(sh, { k: 'u', sid: 'l', t: at(3, 20, 20, 0) + m * 60000, text: '现场 ' + m }, clock, 2026);
    addEvent(sh, { k: 'a', sid: 'l', t: at(3, 20, 20, 0) + m * 60000 + 30000, model: 'x', out: 1 }, clock, 2026);
  }
  return sh;
}
const heatRows = (S) => buildCards(S, { clock }).cards.find((c) => c.id === 'heat').viz.find((v) => v.type === 'facts').rows;

test('最忙那天是找回来的记录：照写日期和消息数，不写一共忙了、中间最长歇了，换一句说明；全年时长不受影响', () => {
  const sh = lostYear();
  assert.strictEqual(sh.days['2026-03-20'].hu, 60);
  const S = buildStats(sh, { year: 2026, name: 'C', clock });
  assert.strictEqual(S.busiest.key, '2026-03-20');
  assert.strictEqual(S.busiest.u, 60);
  assert.strictEqual(S.busiest.lost, true);
  assert.ok(S.busiest.busy > 0, '格子照记');
  // 全年忙碌时长 = 各天格子相加，找回那天也在里面，只算一次
  assert.strictEqual(S.totals.activeMs, S.calBusy.reduce((x, y) => x + y, 0) * 60000);
  assert.ok(S.calBusy[dayIndexOf('2026-03-20')] * 60000 === S.busiest.busy);
  setLang('zh');
  const card = buildCards(S, { clock }).cards.find((c) => c.id === 'heat');
  assert.strictEqual(card.line, '这一天你发了 {60} 条消息');
  let rows = heatRows(S);
  assert.deepStrictEqual(rows.find((r) => r[0] === '这天的记录'), ['这天的记录', '详细的已经清掉了，只找回你说的话']);
  for (const k of ['一共忙了', '中间最长歇了', '开工到收工']) assert.ok(!rows.some((r) => r[0] === k), k + ' ' + JSON.stringify(rows));
  setLang('en');
  rows = heatRows(S);
  assert.deepStrictEqual(rows.find((r) => r[0] === 'That day'), ['That day', 'Log cleared; only your messages recovered']);
  for (const k of ['Busy time', 'Longest break', 'First to last']) assert.ok(!rows.some((r) => r[0] === k), k);
  setLang('zh');
  // 和 busyDay() 本身比：多出来的全年时长正好是找回那天的格子
  const S0 = buildStats(busyDay(), { year: 2026, name: 'C', clock });
  assert.strictEqual(S.totals.activeMs - S0.totals.activeMs, S.busiest.busy);
});

test('找回记录的判据：那天一半以上的消息是从输入历史找回来的才算；聚合本合并后照样认得出', () => {
  assert.strictEqual(lostDay({ u: 10, hu: 6 }), true);
  assert.strictEqual(lostDay({ u: 10, hu: 5 }), false, '一半对一半不算');
  assert.strictEqual(lostDay({ u: 10 }), false, '旧缓存、旧版导出没有这个数：不算');
  // 当天找回 60 句，另外现场聊了 70 句（有回复）：不算找回记录，时长照写
  const S = buildStats(lostYear(60, 70), { year: 2026, name: 'C', clock });
  assert.strictEqual(S.busiest.key, '2026-03-20');
  assert.strictEqual(S.busiest.lost, false);
  setLang('zh');
  assert.ok(heatRows(S).some((r) => r[0] === '一共忙了'));
  assert.ok(!heatRows(S).some((r) => r[0] === '这天的记录'));
  // 聚合本：另一家同一天回了几次、你没开口，合起来还是找回记录（hu 跟着加起来）
  const other = newShard('codex');
  for (let m = 0; m < 5; m++) addEvent(other, { k: 'a', sid: 'o', t: at(3, 20, 15, m), model: 'x', out: 1 }, clock, 2026);
  const all = newShard('all');
  mergeShard(all, JSON.parse(JSON.stringify(lostYear())));
  mergeShard(all, other);
  assert.strictEqual(all.days['2026-03-20'].hu, 60);
  assert.strictEqual(buildStats(all, { year: 2026, name: 'AI', clock }).busiest.lost, true);
  // 导出、再并进来也带着
  assert.strictEqual(cleanShard(lostYear()).days['2026-03-20'].hu, 60);
});

test('Claude Code 从输入历史找回的消息带着 hist 标记（详细记录还在的部分不带）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-hist-'));
  const file = path.join(dir, 'history.jsonl');
  const cut = at(5, 1, 0, 0);
  fs.writeFileSync(file, [{ timestamp: at(3, 20, 9, 0), display: '早先的一句', sessionId: 'a', project: 'D:/p' }, { timestamp: at(3, 20, 9, 1), display: '/clear' }, { timestamp: at(5, 2, 9, 0), display: '详细记录里有的', sessionId: 'b' }].map((o) => JSON.stringify(o)).join('\n'));
  const got = [];
  const shard = { ever: { t0: cut }, notes: [] };
  claudeSrc.after.call({ _history: file }, shard, { emit: (e) => got.push(e) });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].hist, 1);
  assert.strictEqual(got[0].text, '早先的一句');
});

test('数字自查：找回记录那天不核对时长；写了一共忙了、少了那句说明、判据对不上都能抓到；演示数据不受影响', () => {
  setLang('zh');
  const r = demoReport({ year: 2026, lang: 'zh' });
  setLang('zh');
  assert.strictEqual(r.all.title.id, 'nail', '演示的年度称号还是文件钉子户');
  for (const b of [r.all, ...r.books]) assert.ok(!b.stats.busiest || !b.stats.busiest.lost, b.id + ' 演示数据里没有找回记录');
  const b = r.books.find((x) => x.id === 'claude');
  const B = b.stats.busiest;
  B.hu = B.u;
  B.lost = true;
  B.busy = 60000; // 找回那天格子很少：不显示，所以不核对
  const zone = makeClock(r.zone);
  const idx = b.cards.findIndex((c) => c.id === 'heat');
  b.cards[idx] = buildCards(b.stats, { clock: zone }).cards.find((c) => c.id === 'heat');
  assert.deepStrictEqual(auditReport(r, 'zh').filter((p) => p.startsWith('claude')), []);
  const facts = b.cards[idx].viz.find((v) => v.type === 'facts');
  facts.rows.push(['一共忙了', '0.0 小时（同时开几个窗口只算一次）']);
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('找回来的记录') && p.includes('一共忙了')));
  facts.rows.splice(0, facts.rows.length, ...facts.rows.filter((x) => x[0] !== '一共忙了' && x[0] !== '这天的记录'));
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('没写那句说明')));
  B.hu = 0;
  assert.ok(auditReport(r, 'zh').some((p) => p.includes('算不算找回记录')));
});
