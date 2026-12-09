// 把各家的原始统计拼成一份完整报告：每家一本 + 聚合版一本。
// 卡片和名字中英文各出一份（book.i18n.zh / book.i18n.en），顶层字段是 lang 那一份；网页切语言时用 useLang 换。
import { brand, brandText, ORDER } from './brands.js';
import { mergeShard, newShard } from './shard.js';
import { buildMix, buildStats, saidOf } from './stats.js';
import { buildCards } from './cards.js';
import { addStory } from './story.js';
import { getLang, LANGS, setLang, useLang } from './i18n.js';
import { dayIndex, makeClock } from './time.js';
import { holidayRegion } from './holidays.js';

// prices：用户本机 CC Switch 的价格覆盖（src/node/prices.js 读来的），没有就用内置的 CC Switch 默认价格
// machines：合进来几台电脑（多台时总览和抬头写「含 N 台电脑」）
export function buildReport({ year, zone, shards }, { who = '', now = Date.now(), prices = null, lang = getLang(), machines = 1 } = {}) {
  const clock = makeClock(zone);
  const p = clock.parts(now);
  const todayKey = p.y === year ? p.key : '';
  const elapsed = p.y === year ? dayIndex(p.key) + 1 : p.y > year ? 366 : 0;
  // 节假日劳模按哪一套假日算：东八区或中文界面用中国的放假安排，否则用美国联邦假日（见 holidays.js）。
  // 只在这里按生成报告时的语言定一次，中英文两份卡片用同一份统计，称号不会因为切语言而变
  const off = Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - Math.floor(now / 60000) * 60000) / 60000);
  const holiday = holidayRegion(off, lang);
  const ids = Object.keys(shards).sort((a, b) => {
    const ia = ORDER.indexOf(a);
    const ib = ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  const books = [];
  const statsList = [];
  for (const id of ids) {
    const sh = shards[id];
    const b = brand(id);
    const S = buildStats(sh, { year, name: b.name, full: b.full, prices, clock, holiday });
    if (!S.activeDays) continue;
    statsList.push(S);
    books.push({ id, name: b.name, full: b.full, ink: b.ink, soft: b.soft, stats: S });
  }
  books.sort((a, b) => b.stats.cal.reduce((x, y) => x + y, 0) - a.stats.cal.reduce((x, y) => x + y, 0));

  let all = null;
  if (statsList.length >= 2) {
    const merged = newShard('all');
    for (const id of ids) mergeShard(merged, JSON.parse(JSON.stringify(shards[id])));
    // 聚合版里各家的补充说明不再重复
    merged.notes = [];
    const b = brand('all');
    const S = buildStats(merged, { year, name: 'AI', full: b.full, prices, clock, holiday });
    // 最忙那天用了哪几家（没有项目名时写这个）
    if (S.busiest) {
      const i = dayIndex(S.busiest.key);
      S.busiest.ais = books.filter((bk) => bk.stats.cal[i] > 0).map((bk) => bk.id);
    }
    // 你说 : 它回 的比例，只拿有 token 记录的那几家来比
    const withTok = statsList.filter((s) => s.totals.out > 0);
    const T = S.totals;
    S.said = saidOf(T.utok, T.out, T.uchars, T.chars, withTok.reduce((x, s) => x + s.totals.utok, 0), withTok.reduce((x, s) => x + s.totals.out, 0));
    // 只聊不动手的会话：只数记得下动手的那几家
    S.quiet = statsList.reduce((q, s) => ({ n: q.n + s.quiet.n, of: q.of + s.quiet.of }), { n: 0, of: 0 });
    const mix = buildMix(statsList, year);
    // 每家每月的动静，画多色年轮用
    const layers = books.map((bk) => ({ id: bk.id, name: bk.name, ink: bk.ink, months: bk.stats.months.map((m) => Math.round(m.score)) }));
    all = { id: 'all', name: b.name, full: b.full, ink: b.ink, soft: b.soft, mix, layers, stats: S };
  }

  // 中英文各做一遍卡片
  const before = getLang();
  for (const L of LANGS) {
    setLang(L);
    for (const bk of books) {
      const c = buildCards(bk.stats, { clock, elapsed, prices, machines });
      const st = addStory(bk.stats, c, { elapsed });
      (bk.i18n || (bk.i18n = {}))[L] = { ...brandText(bk.id, L), cards: c.cards, summary: c.summary, title: c.title, clockTitle: c.clockTitle, guess: st.guess, opening: st.opening };
    }
    if (all) {
      for (const s of all.mix.list) s.name = brandText(s.id, L).name;
      const costParts = statsList.map((s) => ({ id: s.src, name: brandText(s.src, L).name, cny: s.cost && s.cost.priced ? s.cost.cny : 0 }));
      const c = buildCards(all.stats, { clock, elapsed, prices, mix: all.mix, costParts, machines });
      const st = addStory(all.stats, c, { mix: all.mix, elapsed });
      (all.i18n || (all.i18n = {}))[L] = { ...brandText('all', L), cards: c.cards, summary: c.summary, title: c.title, clockTitle: c.clockTitle, guess: st.guess, opening: st.opening };
    }
  }
  setLang(before);
  const report = { v: 3, year, zone, who, todayKey, elapsed, generatedAt: now, books, all, lang, machines };
  return useLang(report, lang);
}

export { useLang };

// 从作息猜时区：一天里最安静的 5 个小时，大概就是凌晨 1 点半到 6 点半。
// 返回推测的 UTC 偏移（小时），数据太少返回 null。
export function guessOffset(shards) {
  const hrs = new Array(24).fill(0);
  let total = 0;
  for (const id in shards) {
    const h = shards[id].hoursUTC;
    if (!h) continue;
    for (let i = 0; i < 24; i++) {
      hrs[i] += h[i];
      total += h[i];
    }
  }
  if (total < 300) return null;
  let best = 0;
  let bestSum = Infinity;
  for (let s = 0; s < 24; s++) {
    let sum = 0;
    for (let k = 0; k < 5; k++) sum += hrs[(s + k) % 24];
    if (sum < bestSum) {
      bestSum = sum;
      best = s;
    }
  }
  if (bestSum / total > 0.06) return null; // 没有明显的睡觉时间，不猜
  const centerUTC = best + 2.5;
  let off = 4 - centerUTC; // 当地凌晨 4 点左右最安静
  while (off > 14) off -= 24;
  while (off < -12) off += 24;
  return Math.round(off);
}
