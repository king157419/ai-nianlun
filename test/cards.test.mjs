import test from 'node:test';
import assert from 'node:assert';
import { balanceOK, cmdGroups, pickTitles, TITLES, traits } from '../src/core/cards.js';
import { DICT, setLang, useLang } from '../src/core/i18n.js';
import { addEvent, newShard } from '../src/core/shard.js';
import { buildStats, topFiles } from '../src/core/stats.js';
import { makeClock } from '../src/core/time.js';
import { shareText } from '../src/core/share.js';
import { styledShareSVG } from '../src/core/panel.js';
import { cmdName } from '../src/core/shard.js';
import { demoReport } from '../src/node/demo.js';
import { PAGE_ORDER } from '../src/core/story.js';
import { renderCard } from '../src/cli/render.js';
import { strWidth } from '../src/cli/term.js';

const report = demoReport({ year: 2026 });
const books = [report.all, ...report.books];

test('命令名：git、npm 带子命令，脚本文件名不带', () => {
  assert.strictEqual(cmdName('git status'), 'git status');
  assert.strictEqual(cmdName('cd D:/work/x && git commit -m "x"'), 'git commit');
  assert.strictEqual(cmdName('npm run dev'), 'npm run dev');
  assert.strictEqual(cmdName('npm.cmd test -- --watch'), 'npm test');
  assert.strictEqual(cmdName('python secret_project.py'), 'python');
  assert.strictEqual(cmdName('node build.js'), 'node');
});

const STORY = new Set(['night', 'catch', 'trivia', 'credits']);
test('卡片：0.1.7 的页序（封面 → 口头禅 → 各家与模型 → … → 称号揭晓 → 片尾）；每张一个大字、一句短话，没有「说明」', () => {
  for (const b of books) {
    const base = b.cards.filter((c) => !STORY.has(c.id));
    assert.ok(base.length >= 5 && base.length <= 10, b.id + ' 有 ' + base.length + ' 张');
    assert.strictEqual(b.cards[0].id, 'cover');
    assert.strictEqual(base[base.length - 1].id, 'title');
    // 按 PAGE_ORDER 排；片尾在最后，称号揭晓紧挨在它前面（没有收集册了）
    const ids = b.cards.map((c) => c.id);
    assert.deepStrictEqual(ids, PAGE_ORDER.filter((id) => ids.includes(id)), b.id);
    assert.strictEqual(ids[ids.length - 1], 'credits', b.id);
    assert.strictEqual(ids[ids.length - 2], 'title', b.id);
    for (const c of b.cards) {
      assert.ok(c.big && String(c.big).length, b.id + '/' + c.id + ' 缺大字');
      const plain = String(c.line).replace(/[{}]/g, '');
      assert.ok(plain.length <= 22, `${b.id}/${c.id} 一句话太长：${plain}`);
      assert.ok(!/上传|截至|一家一种颜色|叠在一起|超过\s*\d+%\s*的人/.test(plain + c.kicker), b.id + '/' + c.id);
    }
  }
  const ids = report.all.cards.map((c) => c.id);
  assert.deepStrictEqual(ids, PAGE_ORDER, '聚合版 13 张一张不少');
  // 聚合版的排行是各家 AI 和模型合一页，单家是模型
  assert.strictEqual(report.all.cards.find((c) => c.id === 'rank').kicker, '各家与模型');
  assert.strictEqual(report.books[0].cards.find((c) => c.id === 'rank').kicker, '模型排行');
  // 命令榜：大字是跑得最多的那条命令；排行按大命令归组，后面写前几个子命令
  const cc = report.all.cards.find((c) => c.id === 'commands');
  assert.strictEqual(cc.big, 'git status');
  const rows = cc.viz[0].rows;
  assert.strictEqual(rows[0].label, 'git');
  assert.ok(/^status \d/.test(rows[0].note), rows[0].note);
  assert.deepStrictEqual(cmdGroups([['git status', 5], ['npm test', 4], ['git diff', 2], ['pytest', 1]]).map((g) => [g.name, g.n, g.note]), [
    ['git', 7, 'status 5 / diff 2'],
    ['npm', 4, ''],
    ['pytest', 1, ''],
  ]);
});

test('称号：有门槛，作息称号和作息数据不打架', () => {
  for (const b of books) {
    const t = pickTitles(b.stats).traits;
    if (b.clockTitle && b.clockTitle.id === 'night') assert.ok(t.night >= 0.3 && (t.peak >= 21 || t.peak < 5), b.id);
    if (b.clockTitle && b.clockTitle.id === 'early') assert.ok(t.morning >= 0.15 && t.peak < 12, b.id);
  }
  // 全勤要名副其实：出勤 84% 不叫全勤，叫常驻嘉宾；95% 以上才是全勤战神
  const S0 = report.all.stats;
  const at = (days, elapsed) => pickTitles({ ...S0, activeDays: days, streak: { ...S0.streak, len: 20 }, longestSes: null }, null, elapsed);
  const t84 = at(285, 339);
  assert.notStrictEqual(t84.main.id, 'perfect');
  assert.ok(!t84.all.includes('全勤战神'), t84.all.join(','));
  assert.ok(t84.all.includes('常驻嘉宾'));
  assert.ok(at(330, 339).all.includes('全勤战神'));
  assert.ok(!at(330, 339).all.includes('常驻嘉宾'));
  // 演示数据：哪个称号都对得上自己的门槛
  for (const b of books) {
    const t = pickTitles(b.stats, b.mix || null, report.elapsed);
    if (b.title.id === 'perfect') assert.ok(t.traits.attend >= 0.95, b.id);
    if (b.title.id === 'daily') assert.ok(t.traits.attend < 0.95, b.id);
    if (b.title.id === 'marathon') assert.ok(t.traits.longMs >= 4 * 3600000, b.id);
  }
  // 数据很少的人只能是佛系体验官
  const thin = { ...report.books[0].stats, activeDays: 2 };
  assert.strictEqual(pickTitles(thin).main.name, '佛系体验官');
});

// 一份「刚好什么称号都不中」的画像，各项再单独拨过门槛或差一点
const BASE = { night: 0.1, morning: 0.05, office: 0.4, weekend: 0.2, peak: 15, toolPerU: 3, longMs: 3600000, days: 100, passed: 300, attend: 0.33, streak: 10, projects: 4, u: 2000, redo: 20, thanks: 20, tokPerU: 30, ratio: 50, gitN: 100, gitShare: 0.3, fileN: 80, busyU: 60, avgU: 20,
  cny: 5000, nModels: 4, topModel: 0.6, modelsSeen: 4, sessions: 300, perSes: 6, agentN: 200, contN: 50, giveupN: 10, whyN: 100, helpN: 300, add: 50000, del: 5000, tool: 6000, readShare: 0.3, editShare: 0.2, readN: 1800, editN: 1200, webN: 300, webShare: 0.08, cmdAll: 2000, rmN: 40, opsN: 40, opsShare: 0.02, projDays: 40, projShare: 0.4, overnight: 2, gap: 10, gapAfter: 5, surge: 2, surgeU: 300, surgeM: 6,
  quietN: 100, quietOf: 300, quietShare: 0.33, nlN: 20000, hanShare: 0.8, parPeak: 3, parDays: 0, holN: 3, holNeed: 5, holShare: 0.1 };
const CASES = {
  night: [{ night: 0.3, peak: 23 }, { night: 0.29, peak: 23 }],
  early: [{ morning: 0.2, peak: 8 }, { morning: 0.2, peak: 13 }],
  office: [{ office: 0.65 }, { office: 0.64 }],
  weekend: [{ weekend: 0.4 }, { weekend: 0.39 }],
  marathon: [{ longMs: 4 * 3600000 }, { longMs: 3.9 * 3600000 }],
  boss: [{ toolPerU: 10 }, { toolPerU: 9.9 }],
  perfect: [{ attend: 0.95, days: 285 }, { attend: 0.94, days: 282 }],
  daily: [{ attend: 0.84, days: 252 }, { attend: 0.5, days: 150 }],
  multi: [{ projects: 15 }, { projects: 14 }],
  redo: [{ redo: 100 }, { redo: 99 }],
  polite: [{ thanks: 100 }, { thanks: 99 }],
  poet: [{ tokPerU: 80 }, { tokPerU: 79 }],
  terse: [{ ratio: 200 }, { ratio: 199 }],
  git: [{ gitN: 150, gitShare: 0.4 }, { gitN: 149, gitShare: 0.9 }],
  nail: [{ fileN: 150 }, { fileN: 149 }],
  blitz: [{ busyU: 120 }, { busyU: 119 }],
  whale: [{ cny: 20000 }, { cny: 19999 }],
  hopper: [{ nModels: 8 }, { nModels: 7 }],
  loyal: [{ topModel: 0.95 }, { topModel: 0.95, modelsSeen: 1 }],
  contractor: [{ agentN: 600 }, { agentN: 599 }],
  cont: [{ contN: 200 }, { contN: 199 }],
  giveup: [{ giveupN: 20 }, { giveupN: 19 }],
  why: [{ whyN: 320 }, { whyN: 319 }],
  delegator: [{ helpN: 700 }, { helpN: 699 }],
  minus: [{ del: 50001 }, { del: 50000 }],
  rmrf: [{ rmN: 80 }, { rmN: 79 }],
  reader: [{ readShare: 0.6, editShare: 0.05 }, { readShare: 0.6, editShare: 0.06 }],
  ops: [{ opsN: 300, opsShare: 0.15 }, { opsN: 49, opsShare: 0.5 }],
  web: [{ webShare: 0.2 }, { webShare: 0.19 }],
  monk: [{ projShare: 0.8 }, { projShare: 0.79 }],
  fresh: [{ perSes: 3 }, { perSes: 3.1 }],
  overnight: [{ overnight: 5 }, { overnight: 4 }],
  comeback: [{ gap: 30, gapAfter: 3 }, { gap: 30, gapAfter: 2 }],
  surge: [{ surge: 4 }, { surge: 4, surgeU: 199 }],
  duck: [{ quietShare: 0.65 }, { quietShare: 0.65, quietOf: 29 }],
  bilingual: [{ hanShare: 0.35 }, { hanShare: 0.5, nlN: 4999 }],
  parallel: [{ parPeak: 4, parDays: 3 }, { parPeak: 4, parDays: 2 }],
  holiday: [{ holN: 5 }, { holN: 4 }],
};

test('称号门槛：每个称号过门槛就中、差一点就不中；基准画像一个都不中', () => {
  for (const x of TITLES) assert.ok(!x.need(BASE), x.id + ' 基准画像不该中');
  assert.deepStrictEqual(Object.keys(CASES).sort(), TITLES.map((x) => x.id).sort(), '每个称号都要有门槛测试');
  for (const x of TITLES) {
    const [yes, no] = CASES[x.id];
    assert.ok(x.need({ ...BASE, ...yes }), x.id + ' 过了门槛却没中');
    assert.ok(!x.need({ ...BASE, ...no }), x.id + ' 没过门槛却中了');
    assert.ok(x.score({ ...BASE, ...yes }) >= 1 - 1e-9, x.id + ' 刚过门槛的分数该 ≥ 1');
  }
  // 多家：至少三家且最多的一家不过半才算端水
  assert.ok(balanceOK({ list: [{ share: 0.45 }, { share: 0.3 }, { share: 0.25 }] }));
  assert.ok(!balanceOK({ list: [{ share: 0.55 }, { share: 0.3 }, { share: 0.15 }] }));
  assert.ok(!balanceOK({ list: [{ share: 0.5 }, { share: 0.5 }] }));
  // 中英夹心饼两头都有边：汉字太多、太少都不算
  const bi = TITLES.find((x) => x.id === 'bilingual');
  assert.ok(bi.need({ ...BASE, hanShare: 0.65 }) && !bi.need({ ...BASE, hanShare: 0.66 }) && !bi.need({ ...BASE, hanShare: 0.34 }));
  assert.ok(bi.score({ ...BASE, hanShare: 0.5 }) > bi.score({ ...BASE, hanShare: 0.62 }), '越接近一半一半分越高');
  // 节假日劳模：没有假日表的年份（holNeed 为 0）不判；美国联邦假日门槛是 3 天
  const ho = TITLES.find((x) => x.id === 'holiday');
  assert.ok(!ho.need({ ...BASE, holN: 30, holNeed: 0 }));
  assert.ok(ho.need({ ...BASE, holN: 3, holNeed: 3 }));
  assert.ok(ho.score({ ...BASE, holN: 30, holShare: 1 }) <= 1.5, '天天来的人假日自然也在，分数封顶 1.5');
  // 三五句话、AI 动手多，也不算一人成军
  assert.ok(!TITLES.find((x) => x.id === 'boss').need({ ...BASE, toolPerU: 20, u: 29 }));
});

test('演示数据（发布片、README 配图都用它）的年度称号永远是「文件钉子户」，中英文都是', () => {
  for (const lang of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang });
    assert.strictEqual(r.all.title.id, 'nail', lang + ' 得到 ' + r.all.title.id);
  }
});

test('新称号的证据句带数字，中文证据不超过 22 个字（称号页的一句话）', () => {
  for (const L of ['zh', 'en']) {
    setLang(L);
    for (const x of TITLES) {
      const [yes] = CASES[x.id];
      const proof = x.proof({ ...BASE, ...yes });
      assert.ok(/\{[^}]*\d[^}]*\}/.test(proof), x.id + ' 证据没有数字：' + proof);
      if (L === 'zh') assert.ok(proof.replace(/[{}]/g, '').length <= 22, x.id + ' 证据太长：' + proof);
    }
  }
  setLang('zh');
});

test('称号：中英文各一套名字和判词，中文判词不超过 18 字，英文不是直译（没有中文）', () => {
  const ids = [...TITLES.map((x) => x.id), 'balance', 'light', 'steady'];
  assert.ok(ids.length >= 34, '称号太少');
  for (const id of ids) {
    for (const L of ['zh', 'en']) {
      assert.ok(DICT[L]['t.' + id], L + ' 缺称号名 ' + id);
      assert.ok(DICT[L]['q.' + id], L + ' 缺判词 ' + id);
    }
    assert.ok([...DICT.zh['q.' + id]].length <= 18, id + ' 判词太长：' + DICT.zh['q.' + id]);
    assert.ok(DICT.en['q.' + id].length <= 44, id + ' 英文判词太长');
    assert.ok(!/[一-鿿]/.test(DICT.en['t.' + id] + DICT.en['q.' + id]), id);
  }
  assert.strictEqual(new Set(ids.map((id) => DICT.zh['t.' + id])).size, ids.length, '中文称号重名');
  assert.strictEqual(new Set(ids.map((id) => DICT.en['t.' + id])).size, ids.length, '英文称号重名');
  // 证据里不带文件名（分享出去也不露）
  for (const b of books) for (const f of b.stats.topFiles) assert.ok(!b.title.proof.includes(f.name), b.id);
  // 演示数据里各本的称号不全一样
  assert.ok(new Set(books.map((b) => b.title.id)).size >= 3, books.map((b) => b.title.id).join(','));
  for (const b of books) assert.ok(b.title.quip && b.cards.find((c) => c.id === 'title').quip === b.title.quip, b.id);
});

test('最忙的一天：写那天在忙哪一两个项目、一共忙了多久、中间最长歇了多久（没有像样的空档就写开工到收工）；没有项目就写用了哪几家和会话数', () => {
  const heat = report.all.cards.find((c) => c.id === 'heat');
  assert.strictEqual(heat.kicker, '最忙的一天');
  assert.ok(/^这一天你发了 \{\d+\} 条消息$/.test(heat.line), heat.line);
  const facts = heat.viz.find((v) => v.type === 'facts').rows;
  const busy = facts.find((r) => r[0] === '那天你在忙');
  assert.ok(busy && busy[2] === true, '项目名要标成用户自己的内容');
  const names = report.all.stats.projects.map((p) => p.name);
  for (const n of busy[1].split('、')) assert.ok(names.includes(n), n);
  assert.ok(busy[1].split('、').length <= 2);
  assert.ok(facts.some((r) => r[0] === '一共忙了' && /小时|分钟/.test(r[1])), JSON.stringify(facts));
  // 演示里聚合版那天中间歇了 5.8 小时：写歇了多久、几点到几点，不再写开工到收工
  assert.ok(facts.some((r) => r[0] === '中间最长歇了' && /^[\d.]+ 小时（\S+ \d+:\d\d → \S+ \d+:\d\d）$/.test(r[1])) && !facts.some((r) => r[0] === '开工到收工'), JSON.stringify(facts));
  assert.ok(!facts.some((r) => /最长那个|前后多久/.test(r[0])));
  // 没有项目的那家（演示里的 DeepSeek）：写用了几个会话
  const ds = report.books.find((b) => b.id === 'deepseek').cards.find((c) => c.id === 'heat');
  const row = ds.viz.find((v) => v.type === 'facts').rows.find((r) => r[0] === '那天你在忙');
  assert.ok(row && /\d+ 个会话/.test(row[1]) && row[2] !== true, JSON.stringify(row));
  // 聚合版的「最忙那天」统计里带着当天用了哪几家
  assert.ok(report.all.stats.busiest.ais.length >= 1);
});

test('0.1.7 删并：总览、纪录、活跃高峰、最拼的一周、收集册不再单独成页；连续几天、几点最忙进花絮；每个数只说一次', () => {
  for (const b of books) {
    const ids = b.cards.map((c) => c.id);
    for (const gone of ['overview', 'records', 'clock', 'weeks', 'titles', 'models']) assert.ok(!ids.includes(gone), b.id + ' 还有 ' + gone);
  }
  const S = report.all.stats;
  const C = report.all.cards;
  const plain = (c) => JSON.stringify(c).replace(/[{}]/g, '');
  // 封面：消息、会话、开工天数、出勤都在；不写称号、不写最晚收工
  const cover = C.find((c) => c.id === 'cover');
  assert.strictEqual(cover.big, '2,097');
  assert.ok(plain(cover).includes('600 个') && plain(cover).includes('286 天') && plain(cover).includes('84%'), plain(cover));
  assert.ok(!plain(cover).includes(report.all.title.name) && !plain(cover).includes('5:51'));
  // 花絮：5–6 条，有连续几天和几点最忙，没有最长消息，没有副标题
  const tv = C.find((c) => c.id === 'trivia');
  const rows = tv.viz[0].rows.map((r) => r.replace(/[{}]/g, ''));
  assert.ok(rows.length >= 5 && rows.length <= 6, rows.join(' / '));
  assert.ok(rows.some((r) => r.startsWith('连续 ' + S.streak.len + ' 天')) && rows.some((r) => /^下午 \d+ 点最忙$/.test(r)), rows.join(' / '));
  assert.ok(!rows.some((r) => /最长一条消息/.test(r)) && !tv.line);
  // 你说的和它回的：只留比例和两行；口头禅、「不对」「谢谢」不在这里
  const vs = C.find((c) => c.id === 'versus');
  assert.deepStrictEqual(vs.viz[0].rows.map((r) => r[0]), ['你说了', '它回了']);
  // 那一夜：底下不再重复「最晚收工」；文件只留前三名；命令回放不带读/改/跑的比例条
  assert.ok(!C.find((c) => c.id === 'night').viz.some((v) => v.type === 'facts' && v.rows.some((r) => r[0] === '最晚收工')));
  assert.strictEqual(C.find((c) => c.id === 'file').viz.find((v) => v.type === 'bars').rows.length, 3);
  assert.ok(!C.find((c) => c.id === 'commands').viz.some((v) => v.type === 'stack'));
  // 花费：「怎么估的」「未识别」缩成一句脚注
  const cost = C.find((c) => c.id === 'cost');
  assert.ok(cost.note && !cost.viz.some((v) => v.type === 'facts'), cost.note);
  // 各家与模型：没有「换过的模型」
  assert.ok(!plain(C.find((c) => c.id === 'rank')).includes('换过的模型'));
  // 猜一猜：顶上不再有开场那句（最晚收工）
  assert.ok(!report.all.guess.lead);
  // 网页封面的开场白不剧透：不写称号、那一夜的时刻、口头禅
  for (const b of books) for (const bad of [b.title.name, '5:51', '继续', '收工']) assert.ok(!b.opening.includes(bad), b.id + '：' + b.opening);
});

test('最晚收工和会话结束同一口径：一晚算到早上 6 点，取跨夜最后一次动静（含它的回复）', () => {
  const clock = makeClock('Asia/Shanghai');
  const at = (d, h, m) => Date.UTC(2026, 4, d, h - 8, m);
  // 凌晨的比前一天深夜晚；5 点多仍算这一晚；6 点以后算新的一天
  const sh = newShard('x');
  for (const [d, h, m] of [[3, 23, 50], [4, 1, 10], [5, 3, 42], [6, 22, 0], [7, 6, 30]]) addEvent(sh, { k: 'u', t: at(d, h, m), sid: 's' + d, text: 'hi' }, clock, 2026);
  let S = buildStats(sh, { year: 2026, name: 'x', clock });
  assert.deepStrictEqual([S.late.h, S.late.min, S.late.key], [3, 42, '2026-05-05']);
  // 你 4:59 发了最后一条，它一直回到 5:12：最晚收工是 5:12，和这个会话的结束时刻一样
  const s2 = newShard('y');
  addEvent(s2, { k: 'u', t: at(10, 23, 35), sid: 'n', text: 'hi' }, clock, 2026);
  addEvent(s2, { k: 'u', t: at(11, 4, 59), sid: 'n', text: 'hi' }, clock, 2026);
  addEvent(s2, { k: 'a', t: at(11, 5, 12), sid: 'n', out: 10 }, clock, 2026);
  S = buildStats(s2, { year: 2026, name: 'y', clock });
  const end = clock.parts(S.longestSes.t1);
  assert.deepStrictEqual([S.late.h, S.late.min], [end.h, end.min]);
  assert.deepStrictEqual([S.late.h, S.late.min, S.late.key], [5, 12, '2026-05-11']);
  // 没有凌晨的就取全天最晚
  const day = newShard('z');
  for (const [d, h, m] of [[3, 9, 0], [4, 21, 15], [5, 18, 30]]) addEvent(day, { k: 'u', t: at(d, h, m), sid: 's' + d, text: 'hi' }, clock, 2026);
  S = buildStats(day, { year: 2026, name: 'z', clock });
  assert.deepStrictEqual([S.late.h, S.late.min], [21, 15]);
  // 演示数据：所有页面上的最晚收工都是同一个钟点，而且不比任何会话的结束早（按一晚到 6 点比）
  const L = report.all.stats.late;
  const word = '凌晨 ' + L.h + ':' + String(L.min).padStart(2, '0');
  assert.ok(report.all.summary.rows.find((r) => r.id === 'late').v.startsWith(word));
  assert.ok(shareText(report, report.all).includes(word));
  for (const style of ['minimal', 'detailed']) assert.ok(styledShareSVG(report, report.all, { style }).includes(word), style);
  const sc = (t) => {
    const p = clock.parts(t);
    return (p.h < 6 ? 1440 : 0) + p.h * 60 + p.min;
  };
  assert.ok(sc(report.all.stats.longestSes.t1) <= L.score);
});

test('砸得最狠的文件：按改动次数排、增删行数为辅；只写文件名不写路径；分享默认不带', () => {
  const clock = makeClock('Asia/Shanghai');
  const t = Date.UTC(2026, 4, 1, 4);
  const sh = newShard('x');
  const ev = (file, add, del, k) => addEvent(sh, { k: 't', t: t + k * 1000, sid: 's', cwd: 'D:/work/shop', name: 'Edit', act: 'edit', file, add, del }, clock, 2026);
  for (let k = 0; k < 6; k++) ev('D:\\work\\shop\\src\\app.tsx', 10, 2, k);
  for (let k = 0; k < 6; k++) ev('D:/work/shop/README.md', 1, 0, 10 + k);
  ev('D:/work/shop/a.css', 0, 0, 30);
  const top = topFiles(sh.files);
  assert.deepStrictEqual(top[0], { name: 'app.tsx', n: 6, add: 60, del: 12, proj: 'shop' });
  assert.strictEqual(top[1].name, 'README.md', '次数一样时增删行数多的排前面');
  const card = report.all.cards.find((c) => c.id === 'file');
  assert.ok(card && card.priv && card.big === report.all.stats.topFiles[0].name && !/[\\/]/.test(card.big));
  assert.ok(/^你在它身上砸了 \{\d+\} 次修改$/.test(card.line), card.line);
  const text = shareText(report, report.all);
  assert.ok(!text.includes(card.big), '文字版默认不带文件名');
  assert.ok(shareText(report, report.all, { full: true }).includes(card.big), '--full 才带文件名');
  useLang(report, 'en');
  assert.ok(/^You poured \{\d+\} edits into it$/.test(report.all.cards.find((c) => c.id === 'file').line));
  useLang(report, 'zh');
  setLang('zh');
});

test('分享：默认不带项目名、口头禅，--full 才带', () => {
  const b = report.all;
  const proj = b.cards.find((c) => c.id === 'projects').big;
  const words = b.stats.phrases.slice(0, 3).map((p) => p[0]);
  const text = shareText(report, b);
  const svgs = ['minimal', 'detailed'].map((style) => styledShareSVG(report, b, { style }));
  for (const s of [text, ...svgs]) {
    assert.ok(!s.includes(proj), '默认不能出现项目名 ' + proj);
    for (const p of b.stats.projects) assert.ok(!s.includes(p.name), p.name);
    for (const w of words) assert.ok(!s.includes('「' + w + '」'), w);
  }
  assert.ok(shareText(report, b, { full: true }).includes(proj));
  // 文字版：最想晒的几样（主力工具和占比、折合费用），不要没图例的彩色方块，底部是一键上手的命令
  assert.ok(text.startsWith('我的 2026 AI 年轮'));
  assert.ok(!/[⬜🟨🟧🟥]/u.test(text));
  assert.ok(/主力 Claude Code \d+%/.test(text), text);
  assert.ok(/按 API 价折合 ¥[\d,]+/.test(text), text);
  assert.ok(text.includes('来一份你的：npx ai-nianlun'));
  assert.ok(text.split('\n').length <= 8);
  // 分享图：竖版 1080×1350，自包含（不引用外部文件），印着一键上手的命令
  for (const svg of svgs) {
    assert.ok(svg.startsWith('<svg') && svg.includes('width="1080" height="1350"'));
    assert.ok(!/href=|url\(http/.test(svg));
    assert.ok(svg.includes('来一份你的：npx ai-nianlun'));
  }
});

test('终端：每张卡不超过 62 列', () => {
  for (const b of books) {
    for (const fine of [true, false]) {
      b.cards.forEach((c, i) => {
        for (const r of renderCard(c, b, report, { iw: 62, fine, color: true, index: i, total: b.cards.length })) {
          const w = (r.indent || 0) + r.segs.reduce((x, s) => x + strWidth(s.t), 0);
          assert.ok(w <= 62, `${b.id}/${c.id} 宽 ${w}`);
        }
      });
    }
  }
});

test('新称号要的数：「继续」「算了」「帮我」、睡前派活、断档回归、突然起飞、派帮手、删除和运维命令', async () => {
  const { analyze } = await import('../src/core/text.js');
  const { comebackOf, surgeOf, cmdKindOf } = await import('../src/core/stats.js');
  const acc = { words: {}, phrases: {}, mood: {} };
  for (const s of ['继续', '继续。', 'continue', '继续把测试补上', '算了，我自己来', '这个计算了两遍', '帮我看看', 'never mind']) analyze(s, acc);
  assert.strictEqual(acc.mood.cont, 3); // 整句只有「继续」才算
  assert.strictEqual(acc.mood.giveup, 2); // 「计算了」不算
  assert.strictEqual(acc.mood.help, 1);

  // 断档：年初没开始、年底不用了都不算；回来头 7 天来了几天
  const cal = new Array(365).fill(0);
  for (const i of [10, 11, 12, 60, 61, 63, 64, 200]) cal[i] = 5;
  assert.deepStrictEqual(comebackOf(cal), { gap: 135, after: 1 });
  cal[203] = cal[205] = 5;
  assert.deepStrictEqual(comebackOf(cal), { gap: 135, after: 3 });

  // 突然起飞：之前至少两个月，比月均
  const months = Array.from({ length: 12 }, () => ({ u: 0 }));
  months[2].u = 50;
  months[3].u = 50;
  months[4].u = 400;
  const sg = surgeOf(months);
  assert.strictEqual(sg.m, 5);
  assert.strictEqual(sg.ratio, 8);
  assert.strictEqual(surgeOf([{ u: 0 }, { u: 10 }, { u: 900 }]).ratio, 0, '只有一个月的底子不算');

  const k = cmdKindOf({ rm: 3, 'git reset': 2, 'git status': 10, ssh: 4, 'docker compose': 1, 'npm install': 2, 'npm run dev': 5, 'pip install': 1 });
  assert.deepStrictEqual(k, { all: 28, rm: 5, ops: 5, pkg: 3 });

  // 睡前派活、派帮手：从事件一路算到统计
  const clock = makeClock('Asia/Shanghai');
  const sh = newShard('claude');
  const at = (d, h, m) => Date.UTC(2026, 2, d, h - 8, m);
  for (let d = 1; d <= 6; d++) {
    const sid = 's' + d;
    addEvent(sh, { k: 'u', sid, t: at(d, 23, 30), text: '把这个跑完再睡' }, clock, 2026);
    addEvent(sh, { k: 't', sid, t: at(d, 23, 31), name: 'Agent', act: 'agent' }, clock, 2026);
    addEvent(sh, { k: 't', sid, t: at(d, 23, 32), name: 'wait_agent', act: 'agent' }, clock, 2026);
    // 前 5 晚它又干了 40 分钟；第 6 晚只干了 10 分钟
    addEvent(sh, { k: 'a', sid, t: at(d, 23, 30) + (d <= 5 ? 40 : 10) * 60000, model: 'claude-opus-5-5', out: 10 }, clock, 2026);
  }
  const S = buildStats(sh, { year: 2026, name: 'Claude', clock });
  assert.strictEqual(S.overnight, 5);
  assert.strictEqual(S.spawn, 6, '只数派出去的，等它不算');
  assert.deepStrictEqual(S.quiet, { n: 0, of: 6 });
  const t = traits(S);
  assert.ok(TITLES.find((x) => x.id === 'overnight').need(t));
});

test('README 里的称号表和代码同步：中文表有每个称号和判词，英文表有每个英文名', async () => {
  const fs = await import('node:fs');
  const zh = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const en = fs.readFileSync(new URL('../README.en.md', import.meta.url), 'utf8');
  for (const id of [...TITLES.map((x) => x.id), 'balance', 'light', 'steady']) {
    assert.ok(zh.includes('| ' + DICT.zh['t.' + id] + ' | ' + DICT.zh['q.' + id] + ' |'), 'README 缺 ' + id);
    assert.ok(en.includes('| ' + DICT.en['t.' + id] + ' |'), 'README.en 缺 ' + id);
  }
});
