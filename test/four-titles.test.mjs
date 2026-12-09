// 0.1.5：四个新称号要的数（零工具会话、汉字占比、多窗并行、法定节假日）和最拼的一周 / 一个月
import test from 'node:test';
import assert from 'node:assert';
import { addEvent, mergeShard, newShard } from '../src/core/shard.js';
import { buildStats, isoWeek, parOf, peakMonthOf, peakWeekOf, weeksOf } from '../src/core/stats.js';
import { holidayRegion, holidaysOf, usHolidays } from '../src/core/holidays.js';
import { naturalMix } from '../src/core/text.js';
import { makeClock } from '../src/core/time.js';
import { buildReport } from '../src/core/report.js';
import { pickTitles, TITLES, traits } from '../src/core/cards.js';
import { setLang } from '../src/core/i18n.js';
import { panelData, peakLines } from '../src/core/panel.js';
import { cleanShard } from '../src/node/bundle.js';
import { num } from '../src/core/fmt.js';
import { demoReport } from '../src/node/demo.js';
import { auditReport, auditTexts, canon } from '../tools/audit-numbers.mjs';

const clock = makeClock('Asia/Shanghai');
const bj = (m, d, h, min = 0) => Date.UTC(2026, m - 1, d, h - 8, min);

test('法定节假日：2025、2026 年按国务院办公厅的放假安排，调休上班的日子不算', () => {
  const y25 = holidaysOf(2025, 'cn');
  const y26 = holidaysOf(2026, 'cn');
  assert.strictEqual(y25.size, 28); // 1 + 8 + 3 + 5 + 3 + 8
  assert.strictEqual(y26.size, 33); // 3 + 9 + 3 + 5 + 3 + 3 + 7
  for (const k of ['2025-01-01', '2025-01-28', '2025-02-04', '2025-04-06', '2025-05-05', '2025-05-31', '2025-06-02', '2025-10-08']) assert.ok(y25.has(k), k);
  for (const k of ['2025-01-26', '2025-02-08', '2025-04-27', '2025-09-28', '2025-10-11', '2025-10-09']) assert.ok(!y25.has(k), k + ' 是调休上班或普通日子');
  for (const k of ['2026-01-03', '2026-02-15', '2026-02-23', '2026-04-04', '2026-05-05', '2026-06-19', '2026-09-25', '2026-09-27', '2026-10-07']) assert.ok(y26.has(k), k);
  for (const k of ['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10', '2026-10-08']) assert.ok(!y26.has(k), k + ' 是调休上班或普通日子');
  assert.strictEqual(holidaysOf(2024, 'cn'), null, '没有表的年份不瞎猜');
});

test('国际节日：美国联邦假日按规则推算，周六的挪到周五补休、周日的挪到周一，当天和补休都算', () => {
  const y26 = usHolidays(2026);
  for (const k of ['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-07-04', '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25']) assert.ok(y26.has(k), k);
  assert.strictEqual(y26.size, 12);
  const y25 = usHolidays(2025);
  for (const k of ['2025-01-20', '2025-02-17', '2025-05-26', '2025-09-01', '2025-10-13', '2025-11-27']) assert.ok(y25.has(k), k);
  assert.strictEqual(y25.size, 11);
  // 东八区或中文界面用中国的表；别的时区又是英文界面才用美国联邦假日
  assert.strictEqual(holidayRegion(480, 'en'), 'cn');
  assert.strictEqual(holidayRegion(-180, 'zh'), 'cn');
  assert.strictEqual(holidayRegion(-300, 'en'), 'intl');
});

test('中英夹心饼的口径：只算自然语言，代码块、行内代码、路径、日志、标识符不算英文', () => {
  assert.deepStrictEqual(naturalMix('帮我看看这个 bug 为什么 render 不出来'), { han: 12, lat: 2 });
  assert.deepStrictEqual(naturalMix('fix the login page, it is broken'), { han: 0, lat: 7 });
  assert.strictEqual(naturalMix('```js\nconst a = useState(0);\nreturn a;\n```\n好的').lat, 0);
  assert.strictEqual(naturalMix('看下 `npm run build` 和 D:\\work\\app\\index.js 还有 /usr/local/bin').lat, 0);
  assert.strictEqual(naturalMix('TypeError: Cannot read properties of undefined (reading map)\n    at foo (bar.js:1:2)').lat, 0);
  assert.strictEqual(naturalMix('foo_bar v1.2 index.js a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3').lat, 0);
  assert.strictEqual(naturalMix('x'.repeat(3000) + ' hello').lat, 0, '只看前 1500 个字符');
});

test('多窗并行：同一个 10 分钟里收到你消息的不同会话；开着不关的会话不算，同一个会话合并时只算一次', () => {
  const sh = newShard('claude');
  // 3 月 2 日 14:00–14:09 给 4 个会话发了消息；另有一个会话早上开着、晚上才回一句（起止时间重叠但没有并行）
  for (let i = 0; i < 4; i++) addEvent(sh, { k: 'u', sid: 's' + i, t: bj(3, 2, 14, i * 2), text: '继续' }, clock, 2026);
  addEvent(sh, { k: 'u', sid: 'long', t: bj(3, 2, 8), text: '早' }, clock, 2026);
  addEvent(sh, { k: 'u', sid: 'long', t: bj(3, 2, 22), text: '晚' }, clock, 2026);
  // 14:10 进了下一格
  addEvent(sh, { k: 'u', sid: 's9', t: bj(3, 2, 14, 10), text: '继续' }, clock, 2026);
  // 子代理的消息不算
  addEvent(sh, { k: 'u', sid: 'sub', t: bj(3, 2, 14, 3), text: '子任务', sub: true }, clock, 2026);
  let p = parOf(sh.par);
  assert.strictEqual(p.peak, 4);
  assert.strictEqual(p.peakDay, '2026-03-02');
  assert.strictEqual(p.levels[4], 1);
  // 另一台电脑导出的同一个会话（会话编号已换成摘要）并进来：同一格里不重复算
  const other = newShard('claude');
  addEvent(other, { k: 'u', sid: 's0', t: bj(3, 2, 14, 1), text: '继续' }, clock, 2026);
  addEvent(other, { k: 'u', sid: 'x', t: bj(3, 2, 14, 5), text: '继续' }, clock, 2026);
  mergeShard(sh, JSON.parse(JSON.stringify(cleanShard(other))));
  p = parOf(sh.par);
  assert.strictEqual(p.peak, 5, 's0 只算一次，x 是新的');
  // 旧版导出没有 par：照样能合
  const old = cleanShard(newShard('claude'));
  delete old.par;
  assert.doesNotThrow(() => mergeShard(sh, old));
  // 演示数据：一次只开一两个窗口，不该中
  const r = demoReport({ year: 2026, lang: 'zh' });
  assert.ok(r.all.stats.par.peak < 4);
});

test('最拼的一周：按 ISO 周（周一开始）数消息，平常一周是有消息那些周的平均；最拼的一个月', () => {
  assert.deepStrictEqual(isoWeek('2025-11-17'), { y: 2025, no: 47, wd: 0 });
  assert.deepStrictEqual(isoWeek('2025-11-23'), { y: 2025, no: 47, wd: 6 });
  assert.strictEqual(isoWeek('2026-01-01').no, 1);
  assert.strictEqual(isoWeek('2027-01-01').no, 53, '2027 年元旦属于 2026 年第 53 周');
  const days = {};
  const add = (k, u) => (days[k] = { u, own: 1 });
  add('2025-03-03', 10);
  add('2025-06-02', 10);
  add('2025-11-17', 50);
  add('2025-11-23', 30);
  add('2025-11-24', 5);
  const keys = Object.keys(days).sort();
  const weeks = weeksOf(days, keys, 2025);
  assert.strictEqual(weeks[0].from, '2025-01-01');
  assert.strictEqual(weeks[0].no, 1);
  assert.strictEqual(weeks[weeks.length - 1].to, '2025-12-31');
  const projects = { 'D:/work/shop': { days: { '2025-11-17': 40, '2025-11-24': 5 } }, 'D:/work/blog': { days: { '2025-11-23': 3 } }, 'C:/Users/me': { days: { '2025-11-17': 9 } } };
  const pw = peakWeekOf(weeks, projects);
  assert.strictEqual(pw.no, 47);
  assert.strictEqual(pw.from, '2025-11-17');
  assert.strictEqual(pw.to, '2025-11-23');
  assert.strictEqual(pw.u, 80);
  assert.strictEqual(pw.avg, (10 + 10 + 80 + 5) / 4);
  assert.deepStrictEqual(pw.projs, ['shop', 'blog'], '主目录不算项目');
  const months = Array.from({ length: 12 }, () => ({ u: 0 }));
  months[2].u = 10;
  months[10].u = 85;
  assert.deepStrictEqual(peakMonthOf(months), { m: 11, u: 85, x: 85 / 47.5 });
  assert.strictEqual(peakWeekOf(weeks.slice(0, 20)), null, '有消息的周不到 3 个不出这一页');
});

test('最拼的一周并进「最忙的一天」写一行、网页「简约」那一行，数字和交叉核对一致；分享图和文字版不带', () => {
  for (const L of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang: L });
    setLang(L);
    const pw = r.all.stats.peakWeek;
    assert.ok(!r.all.cards.some((x) => x.id === 'weeks'), '最拼的一周不再单独成页');
    const heat = r.all.cards.find((x) => x.id === 'heat');
    const row = heat.viz.find((v) => v.type === 'facts').rows.find((x) => x[0] === (L === 'zh' ? '最拼的一周' : 'Biggest week'));
    assert.ok(row, L + ' 最忙的一天里缺最拼的一周');
    assert.ok(row[1].includes(L === 'zh' ? '第 ' + pw.no + ' 周' : 'Week ' + pw.no) && row[1].includes(num(pw.u)), row[1]);
    const lines = peakLines(panelData(r, r.all));
    assert.strictEqual(lines.length, 2);
    assert.ok(lines[0].includes(String(pw.no)) && !lines.join('').includes('数据看板'), lines[0]);
    assert.deepStrictEqual(auditReport(r, L), []);
    // 交叉核对真的在查：写错周数、倍数会被揪出来
    const C = canon(r, r.all);
    const bad = L === 'zh' ? `第 ${pw.no + 1} 周\n是平常一周的 99 倍` : `Week ${pw.no + 1}\n99× a normal week`;
    assert.strictEqual(auditTexts({ x: bad }, C, L).length, 2);
  }
  setLang('zh');
});

test('四个新称号从事件一路算到称号：树洞客、夹心饼、并行侠、节假日劳模', () => {
  const sh = newShard('claude');
  let n = 0;
  // 2026 年 5 个法定节假日、各一个会话、只聊不动手，话里中英各半
  const hol = [[1, 1], [2, 16], [4, 5], [5, 2], [10, 3]];
  for (const [m, d] of hol) {
    for (let k = 0; k < 8; k++) {
      const sid = 'h' + ++n;
      addEvent(sh, { k: 'u', sid, t: bj(m, d, 10, k), text: '这个 function 为什么 return 不对 please check 一下 ' + 'word '.repeat(60) + '中文 '.repeat(30) }, clock, 2026);
      addEvent(sh, { k: 'a', sid, t: bj(m, d, 10, k) + 30000, model: 'claude-opus-5-5', out: 100 }, clock, 2026);
    }
  }
  // 再来 3 天，每天同一个 10 分钟里给 4 个会话发消息（动手的会话）
  for (const d of [9, 10, 11]) {
    for (let k = 0; k < 4; k++) {
      const sid = 'p' + d + k;
      addEvent(sh, { k: 'u', sid, t: bj(3, d, 15, k), text: '继续' }, clock, 2026);
      addEvent(sh, { k: 't', sid, t: bj(3, d, 15, k) + 1000, name: 'Read', act: 'read' }, clock, 2026);
    }
  }
  const r = buildReport({ year: 2026, zone: 'Asia/Shanghai', shards: { claude: sh } }, { now: Date.UTC(2026, 11, 5), lang: 'zh' });
  const S = r.books[0].stats;
  assert.deepStrictEqual(S.quiet, { n: 40, of: 52 });
  assert.strictEqual(S.holiday.n, 5);
  assert.strictEqual(S.holiday.region, 'cn');
  const t = traits(S, r.elapsed);
  assert.ok(t.hanShare >= 0.35 && t.hanShare <= 0.65, String(t.hanShare));
  assert.ok(t.nlN >= 5000);
  const passed = TITLES.filter((x) => x.need(t)).map((x) => x.id);
  for (const id of ['duck', 'bilingual', 'parallel', 'holiday']) assert.ok(passed.includes(id), id + ' 没中：' + passed.join(','));
  // 同一份数据：东八区以外、英文界面改用美国联邦假日（元旦也在里面，其余几天不是）
  const r2 = buildReport({ year: 2026, zone: 'America/New_York', shards: { claude: JSON.parse(JSON.stringify(sh)) } }, { now: Date.UTC(2026, 11, 5), lang: 'en' });
  assert.strictEqual(r2.books[0].stats.holiday.region, 'intl');
  // 称号和语言无关：一份报告里中英文两套卡片的称号是同一个
  assert.strictEqual(r.books[0].i18n.zh.title.id, r.books[0].i18n.en.title.id);
  // 没有假日表的年份不判
  const sh24 = newShard('claude');
  for (let d = 1; d <= 7; d++) addEvent(sh24, { k: 'u', sid: 'a' + d, t: Date.UTC(2024, 9, d, 2), text: '继续' }, clock, 2024);
  const r3 = buildReport({ year: 2024, zone: 'Asia/Shanghai', shards: { claude: sh24 } }, { now: Date.UTC(2024, 11, 5), lang: 'zh' });
  assert.strictEqual(r3.books[0].stats.holiday, null);
  assert.ok(!pickTitles(r3.books[0].stats).all.includes('节假日劳模'));
});

test('演示数据：四个新称号不换掉主称号，最拼的一周不露项目名到分享物里', async () => {
  const { shareText } = await import('../src/core/share.js');
  const { styledShareSVG } = await import('../src/core/panel.js');
  for (const L of ['zh', 'en']) {
    const r = demoReport({ year: 2026, lang: L });
    setLang(L);
    assert.strictEqual(r.all.title.id, 'nail');
    const pw = r.all.stats.peakWeek;
    for (const p of pw.projs) {
      assert.ok(!shareText(r, r.all).includes(p));
      assert.ok(!styledShareSVG(r, r.all, { style: 'detailed' }).includes(p));
    }
  }
  setLang('zh');
  void buildStats;
});
