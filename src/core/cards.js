// 把统计变成一张张卡片：一张只讲一个大数字或一个名字，外加一句话。
// 终端、网页、分享图都从这里拿内容，各自去画。花括号里的字是要高亮的。文字全部来自 i18n.js，按当前语言出。
//
// 一张卡：{ id, kicker 小标题, big 大字, unit 单位, kind 'num'(数字，可以用大号数字字体) | 'name'(名字),
//          line 一句话, tag 角标, priv 大字是不是用户自己的内容(项目名、说过的话), viz [图…] }
// 图：ring 年轮（只有网页画）/ grid 四格数字 / bars 横条排行 / heat 热力图 / hours 24 小时 / week 一周七天
//     / notes 几句人话 / facts 键值 / stack 占比条

import { BRANDS, brandText } from './brands.js';
import { actName, clockWord, dateOf, hoursOf, mdOf, money, monthName, num, pct, prettyModel, ratioText, timesText } from './fmt.js';
import { getLang, tr } from './i18n.js';
import { cmdGroups } from './panel.js';
import { priceOf, USD_CNY, usdOf } from './price.js';
import { dayIndex, daysInYear } from './time.js';
import { SLOT_MIN } from './shard.js';

const clean = (s) => String(s || '').replace(/[{}]/g, '').trim();
const inkOf = (id) => (BRANDS[id] && BRANDS[id].ink) || '#7d766c';
export const hoursNum = (ms) => {
  const h = ms / 3600000;
  return h >= 10 ? String(Math.round(h)) : h >= 1 ? h.toFixed(1).replace(/\.0$/, '') : '<1';
};
export { money, cmdGroups };

// ---------- 画像用的几个比例 ----------
// elapsed：今年过去了几天（出勤率的分母）；不给就按全年算
// 折合费用的两行小字：怎么估的（按模型名对官方标价，走转接地址也一样）；认不出价钱的模型单列，不悄悄丢掉
export function costFacts(c) {
  const rows = [[tr('cost.basis'), tr('cost.basisV')]];
  if (c && c.unknownTokens > 0) {
    const names = (c.unknownNames || []).slice(0, 2).map(prettyModel).filter(Boolean);
    rows.push([tr('cost.unknown'), tr('cost.unknownV', num(c.unknownTokens), names.join('、') + ((c.unknownNames || []).length > 2 ? '…' : ''))]);
  }
  return rows;
}
// 花费页底下的一句脚注：上面两行并成一句
export function costNote(c) {
  const names = c && c.unknownTokens > 0 ? (c.unknownNames || []).slice(0, 2).map(prettyModel).filter(Boolean).join('、') + ((c.unknownNames || []).length > 2 ? '…' : '') : '';
  return c && c.unknownTokens > 0 ? tr('cost.noteU', num(c.unknownTokens), names) : tr('cost.note');
}

export function traits(S, elapsed = 0) {
  const T = S.totals;
  const passed = Math.max(S.activeDays, Math.min(daysInYear(S.year), elapsed || daysInYear(S.year)));
  const u = T.u || 1;
  const hrs = S.hours;
  const total = hrs.reduce((a, b) => a + b, 0) || 1;
  const sum = (a, b) => {
    let s = 0;
    for (let h = a; h < b; h++) s += hrs[h];
    return s;
  };
  let weekend = 0;
  let office = 0;
  let week = 0;
  const byDay = new Array(7).fill(0);
  for (let i = 0; i < 168; i++) {
    const wd = Math.floor(i / 24);
    const h = i % 24;
    const v = S.wh[i];
    byDay[wd] += v;
    week += v;
    if (wd === 0 || wd === 6) weekend += v;
    else if (h >= 9 && h < 18) office += v;
  }
  return {
    night: (sum(22, 24) + sum(0, 5)) / total,
    morning: sum(5, 9) / total,
    office: week ? office / week : 0,
    weekend: week ? weekend / week : 0,
    byDay: byDay.map((v) => (week ? v / week : 0)), // 0 = 周日
    topDay: byDay.indexOf(Math.max(...byDay)),
    peak: S.peakHour,
    toolPerU: T.u ? T.tool / u : 0,
    longMs: S.longestSes ? S.longestSes.act : 0,
    days: S.activeDays,
    passed,
    attend: passed ? S.activeDays / passed : 0, // 出勤率：开工天数 / 今年过去的天数
    streak: S.streak.len,
    projects: S.projects.filter((p) => p.name !== '主目录').length ? T.projects : 0,
    u: T.u,
    redo: (S.mood && S.mood.redo) || 0,
    thanks: (S.mood && S.mood.thanks) || 0,
    tokPerU: T.u ? (T.utok || 0) / T.u : 0,
    ratio: (S.said && S.said.ratio) || 0,
    ...gitOf(S.cmds),
    fileN: S.topFiles && S.topFiles[0] ? S.topFiles[0].n : 0,
    busyU: S.busiest ? S.busiest.u : 0,
    avgU: S.activeDays ? T.u / S.activeDays : 0,
    ...moreTraits(S),
  };
}

// 新一批称号要看的数
function moreTraits(S) {
  const T = S.totals;
  const m = S.mood || {};
  const acts = Object.fromEntries(S.acts || []);
  const tool = T.tool || 0;
  const k = S.cmdKind || { all: 0, rm: 0, ops: 0, pkg: 0 };
  const inTok = (T.in || 0) + (T.cr || 0) + (T.cw || 0);
  const models = (S.models || []).filter((x) => x.a > 0);
  const proj = (S.projects || []).find((p) => p.name !== '主目录');
  const q = S.quiet || { n: 0, of: 0 };
  const cb = S.comeback || { gap: 0, after: 0 };
  const sg = S.surge || { m: 0, ratio: 0, u: 0 };
  const cp = catchphrase(S);
  return {
    cny: S.cost && S.cost.priced ? S.cost.cny || 0 : 0,
    inTok,
    cacheShare: inTok ? (T.cr || 0) / inTok : 0,
    nModels: S.nModels30 != null ? S.nModels30 : models.filter((x) => x.a >= 30).length,
    topModel: models[0] ? models[0].share : 0,
    modelsSeen: models.length,
    replies: T.a || 0,
    sessions: T.sessions || 0,
    perSes: T.sessions ? T.u / T.sessions : 0,
    agentN: S.spawn || 0,
    contN: m.cont || 0,
    giveupN: m.giveup || 0,
    whyN: m.why || 0,
    helpN: m.help || 0,
    add: T.add || 0,
    del: T.del || 0,
    tool,
    readN: (acts.read || 0) + (acts.search || 0),
    editN: (acts.edit || 0) + (acts.write || 0),
    readShare: tool ? ((acts.read || 0) + (acts.search || 0)) / tool : 0,
    editShare: tool ? ((acts.edit || 0) + (acts.write || 0)) / tool : 0,
    webN: acts.web || 0,
    webShare: tool ? (acts.web || 0) / tool : 0,
    cmdAll: k.all,
    rmN: k.rm,
    opsN: k.ops,
    opsShare: k.all ? k.ops / k.all : 0,
    pkgN: k.pkg,
    pkgShare: k.all ? k.pkg / k.all : 0,
    quietN: q.n,
    quietOf: q.of,
    longLen: S.longest ? S.longest.len || 0 : 0,
    longCJK: !!(S.longest && S.longest.cjk),
    catchN: cp ? cp.n : 0,
    projDays: proj ? proj.days : 0,
    projShare: proj && S.activeDays ? proj.days / S.activeDays : 0,
    overnight: S.overnight || 0,
    gap: cb.gap,
    gapAfter: cb.after,
    surge: sg.ratio,
    surgeU: sg.u,
    surgeM: sg.m,
    ...fourTraits(S),
  };
}

// 0.1.5 的四个称号要看的数
// 多窗并行的口径：一天里至少有一个 10 分钟格子同时有 PAR_N 个以上的会话在收你的消息（见 stats.js 的 parOf）
export const PAR_N = 4;
function fourTraits(S) {
  const q = S.quiet || { n: 0, of: 0 };
  const T = S.totals;
  const han = T.han || 0;
  const lat = T.lat || 0;
  const par = S.par || { peak: 0, levels: [] };
  const hol = S.holiday;
  return {
    quietShare: q.of ? q.n / q.of : 0,
    nlN: han + lat,
    hanShare: han + lat ? han / (han + lat) : 0,
    parPeak: par.peak || 0,
    parDays: (par.levels && par.levels[PAR_N]) || 0,
    holN: hol ? hol.n : 0,
    holNeed: hol ? hol.need : 0, // 0 = 这一年没有假日表，不判
    holShare: hol && hol.of ? Math.min(1, hol.n / hol.of) : 0,
  };
}

// git 跑了几次、占全部命令几成
function gitOf(cmds) {
  let all = 0;
  let git = 0;
  for (const [c, n] of cmds || []) {
    all += n;
    if (c === 'git' || c.startsWith('git ')) git += n;
  }
  return { gitN: git, gitShare: all ? git / all : 0 };
}

// ---------- 还差多少（数据层，界面上不显示）：没点亮的称号离门槛还差多少 ----------
// progress(t) → { cur 主指标现在多少, need 门槛, k 写法, v 差的量（写好的数）, u 单位, w 说的是哪个量 }。
// 有好几个条件的称号，挑还没过的那一个说；过不了的（比如这一年没有假日表）写一句为什么
const up = (x) => Math.max(1, Math.ceil(x - 1e-9));
const gN = (cur, need, u, w = '') => ({ cur, need, k: 'n', v: num(up(need - cur)), u, w });
const gD = (cur, need, u, w = '') => ({ cur, need, k: 'n', v: Math.max(0.1, need - cur).toFixed(1).replace(/\.0$/, ''), u, w });
const gP = (cur, need, w) => ({ cur, need, k: 'pp', v: String(up((need - cur) * 100)), w });
const gT = (cur, need, key, ...args) => ({ cur, need, k: 't', key, args });

// full：true 带上「哪一项」（最忙那天还差 54 条消息）；false 只写差多少；'mini' 终端两栏里的最短写法
export function progressText(p, full = true) {
  if (!p) return '';
  if (full === 'mini') return p.k === 't' ? tr('pg.mt') : p.k === 'money' ? tr('pg.mmoney', p.v) : p.k === 'pp' ? tr('pg.mpp', p.v) : tr('pg.mn', p.v, p.u);
  if (p.k === 't') return tr('pg.' + p.key, ...(p.args || []));
  if (p.k === 'money') return tr('pg.money', p.v);
  const what = full && p.w ? tr('pw.' + p.w) : '';
  return p.k === 'pp' ? tr('pg.pp', p.v, what) : tr('pg.n', p.v, p.u, what);
}
// 离门槛还有多远（0–1），收集册里没点亮的按这个排：最接近的排前面
export const nearOf = (p) => (p && p.need > 0 && p.k !== 't' ? Math.max(0, Math.min(1, p.cur / p.need)) : 0);

// ---------- 点亮了的称号强弱（数据层，只排顺序；0.1.9 起界面上不写门槛、不写倍数） ----------
// over(t) → { cur 你的数, need 门槛, u 单位, w 说的是哪个量, low 越少越好, hi 范围的上限 }
// 有几个条件的称号，挑排名用的那个量（和 score 同一个量），比的是真实的比值（score 有的开了平方）
const oN = (cur, need, u, w = '') => ({ cur, need, u, w });
const oP = (cur, need, w = '') => ({ cur, need, u: 'pct', w });
const OVER = {
  night: (t) => oP(t.night, 0.3, 'night'),
  early: (t) => oP(t.morning, 0.2, 'morning'),
  office: (t) => oP(t.office, 0.65, 'office'),
  weekend: (t) => oP(t.weekend, 0.4, 'weekend'),
  marathon: (t) => oN(t.longMs / H, 4, 'hours', 'longSes'),
  boss: (t) => oN(Math.round(t.toolPerU), 10, 'times', 'actPer'),
  perfect: (t) => oP(t.attend, 0.95, 'attend'),
  daily: (t) => (t.streak >= 60 ? oN(t.streak, 60, 'days', 'streak') : t.days >= 200 ? oN(t.days, 200, 'days') : oP(t.attend, 0.6, 'attend')),
  multi: (t) => oN(t.projects, 15, 'projects'),
  redo: (t) => oN(t.redo, Math.max(30, Math.ceil(0.05 * t.u)), 'times'),
  polite: (t) => oN(t.thanks, Math.max(30, Math.ceil(0.05 * t.u)), 'times'),
  poet: (t) => oN(Math.round(t.tokPerU), 80, 'tokens', 'tokPer'),
  terse: (t) => oN(Math.round(t.ratio), 200, 'ratio', 'terse'),
  git: (t) => oP(t.gitShare, 0.4, 'gitShare'),
  nail: (t) => oN(t.fileN, 150, 'times'),
  blitz: (t) => oN(t.busyU, Math.max(120, Math.ceil(6 * t.avgU)), 'msgs', 'busyDay'),
  whale: (t) => oN(t.cny, 20000, 'money'),
  hopper: (t) => oN(t.nModels, 8, 'models'),
  loyal: (t) => oP(t.topModel, 0.95, 'topModel'),
  contractor: (t) => oN(t.agentN, Math.max(300, 2 * t.sessions), 'helpers'),
  cont: (t) => oN(t.contN, Math.max(60, Math.ceil(0.1 * t.u)), 'times'),
  giveup: (t) => oN(t.giveupN, Math.max(15, Math.ceil(0.01 * t.u)), 'times'),
  why: (t) => oN(t.whyN, Math.max(60, Math.ceil(0.16 * t.u)), 'times'),
  delegator: (t) => oN(t.helpN, Math.ceil(0.35 * t.u), 'times'),
  minus: (t) => oN(t.del, Math.max(2000, t.add), 'lines', 'deleted'),
  rmrf: (t) => oN(t.rmN, Math.max(50, Math.ceil(0.04 * t.cmdAll)), 'times'),
  reader: (t) => oP(t.readShare, 0.6, 'readShare'),
  ops: (t) => oN(t.opsN, Math.max(50, Math.ceil(0.15 * t.cmdAll)), 'times'),
  web: (t) => oN(t.webN, Math.max(150, Math.ceil(0.2 * t.tool)), 'times'),
  monk: (t) => oP(t.projShare, 0.8, 'monk'),
  fresh: (t) => ({ ...oN(t.perSes, 3, 'msgs', 'perSes'), low: true }),
  overnight: (t) => oN(t.overnight, 5, 'nights'),
  comeback: (t) => oN(t.gap, 30, 'days', 'gap'),
  duck: (t) => oP(t.quietShare, 0.65, 'duck'),
  bilingual: (t) => ({ ...oP(t.hanShare, 0.35, 'han'), hi: 0.65 }),
  parallel: (t) => oN(t.parPeak, PAR_N, 'ses', 'par'),
  holiday: (t) => oN(t.holN, t.holNeed, 'days'),
  surge: (t) => oN(t.surge, 4, 'x', 'surge'),
};
// 端水大师：最多那家的占比要在一半以下
export const overOf = (id, t, mix = null) => (id === 'balance' ? (mix && mix.list[0] ? { cur: mix.list[0].share, need: 0.5, u: 'pct', w: 'topAI', low: true } : null) : OVER[id] ? OVER[id](t) : null);

// 强弱（只用来给「你还点亮了这几个」排顺序，不显示）：越少越好的倒过来算，范围类的算 1
export const overX = (o) => (!o || !(o.need > 0) || !(o.cur > 0) ? 0 : o.hi ? 1 : o.low ? o.need / o.cur : o.cur / o.need);

// ---------- 称号：都有门槛，过了门槛的按「超出门槛多少」排 ----------
// 名实相符：门槛写在 need 里，证据（proof）只说过了门槛的那个数。clock: true 的是作息类，作息卡只从这几种里挑。
// 门槛定得让大多数人只中一两个：谁都能中的（比如「用过」）不算称号。
const H = 3600000;
const isPerfect = (t) => t.passed >= 30 && t.attend >= 0.95;
export const TITLES = [
  { id: 'night', clock: true, need: (t) => t.night >= 0.3 && (t.peak >= 21 || t.peak < 5), score: (t) => t.night / 0.3, proof: (t) => tr('p.night', pct(t.night)), progress: (t) => (t.night < 0.3 ? gP(t.night, 0.3, 'night') : gT(0, 1, 'peakNight')) },
  { id: 'early', clock: true, need: (t) => t.morning >= 0.2 && t.peak >= 5 && t.peak < 12, score: (t) => t.morning / 0.2, proof: (t) => tr('p.early', pct(t.morning)), progress: (t) => (t.morning < 0.2 ? gP(t.morning, 0.2, 'morning') : gT(0, 1, 'peakMorning')) },
  { id: 'office', clock: true, need: (t) => t.office >= 0.65, score: (t) => t.office / 0.65, proof: (t) => tr('p.office', pct(t.office)), progress: (t) => gP(t.office, 0.65, 'office') },
  { id: 'weekend', clock: true, need: (t) => t.weekend >= 0.4, score: (t) => t.weekend / 0.4, proof: (t) => tr('p.weekend', pct(t.weekend)), progress: (t) => gP(t.weekend, 0.4, 'weekend') },
  { id: 'marathon', need: (t) => t.longMs >= 4 * H, score: (t) => t.longMs / (4 * H), proof: (t) => tr('p.marathon', hoursOf(t.longMs)), progress: (t) => gD(t.longMs / H, 4, 'hours', 'longSes') },
  // 一条消息平均让 AI 动手 10 次以上，而且至少发过 30 条（三五句话的不算）
  { id: 'boss', need: (t) => t.u >= 30 && t.toolPerU >= 10, score: (t) => t.toolPerU / 10, proof: (t) => tr('p.boss', Math.round(t.toolPerU)), progress: (t) => (t.u < 30 ? gN(t.u, 30, 'msgs') : gD(t.toolPerU, 10, 'times', 'actPer')) },
  // 全勤要名副其实：出勤率至少 95%，而且今年已经过去一个月以上
  { id: 'perfect', need: isPerfect, score: (t) => 1.6 + t.attend, proof: (t) => tr('p.perfect', t.days, t.passed), progress: (t) => (t.passed < 30 ? gT(t.passed, 30, 'wait30') : gN(t.days, Math.ceil(0.95 * t.passed), 'days')) },
  // 常驻嘉宾：来得勤，但不到全勤
  { id: 'daily', need: (t) => !isPerfect(t) && (t.days >= 200 || t.streak >= 60 || (t.passed >= 60 && t.attend >= 0.6)), score: (t) => Math.max(t.days / 200, t.streak / 60, t.attend / 0.6), proof: (t) => (t.streak >= 60 ? tr('p.dailyStreak', t.streak) : tr('p.dailyDays', t.days, pct(t.attend))), progress: (t) => (isPerfect(t) ? gT(1, 1, 'perfectInstead') : t.passed >= 60 ? gN(t.days, Math.min(200, Math.ceil(0.6 * t.passed)), 'days') : gN(t.days, 200, 'days')) },
  { id: 'multi', need: (t) => t.projects >= 15, score: (t) => t.projects / 15, proof: (t) => tr('p.multi', t.projects), progress: (t) => gN(t.projects, 15, 'projects') },
  // 「不对」说得多：至少 30 次，而且每 20 条消息就有一条
  { id: 'redo', need: (t) => t.redo >= 30 && t.u > 0 && t.redo / t.u >= 0.05, score: (t) => t.redo / t.u / 0.05, proof: (t) => tr('p.redo', num(t.redo)), progress: (t) => gN(t.redo, Math.max(30, Math.ceil(0.05 * t.u)), 'times') },
  { id: 'polite', need: (t) => t.thanks >= 30 && t.u > 0 && t.thanks / t.u >= 0.05, score: (t) => t.thanks / t.u / 0.05, proof: (t) => tr('p.polite', num(t.thanks)), progress: (t) => gN(t.thanks, Math.max(30, Math.ceil(0.05 * t.u)), 'times') },
  // 一条消息平均 80 个 token 以上（大约 80 个汉字或 60 个英文词），而且发过 50 条以上
  { id: 'poet', need: (t) => t.u >= 50 && t.tokPerU >= 80, score: (t) => t.tokPerU / 80, proof: (t) => tr('p.poet', Math.round(t.tokPerU)), progress: (t) => (t.u < 50 ? gN(t.u, 50, 'msgs') : gN(t.tokPerU, 80, 'tokens', 'tokPer')) },
  // 你打 1 个 token，它回 200 个以上
  { id: 'terse', need: (t) => t.ratio >= 200, score: (t) => t.ratio / 200, proof: (t) => tr('p.terse', num(Math.round(t.ratio))), progress: (t) => (t.ratio ? gN(t.ratio, 200, 'tokens', 'terse') : gT(0, 200, 'noTokens')) },
  // git 至少 150 次，而且占全部命令四成以上
  { id: 'git', need: (t) => t.gitN >= 150 && t.gitShare >= 0.4, score: (t) => t.gitShare / 0.4, proof: (t) => tr('p.git', num(t.gitN), pct(t.gitShare)), progress: (t) => (t.gitN < 150 ? gN(t.gitN, 150, 'times', 'git') : gP(t.gitShare, 0.4, 'gitShare')) },
  // 一个文件改了 150 次以上（证据里不写文件名，分享出去也不露）
  { id: 'nail', need: (t) => t.fileN >= 150, score: (t) => t.fileN / 150, proof: (t) => tr('p.nail', num(t.fileN)), progress: (t) => gN(t.fileN, 150, 'times', 'nail') },
  // 最忙那天至少 120 条消息，而且是平常一天的 6 倍以上
  { id: 'blitz', need: (t) => t.busyU >= 120 && t.busyU >= 6 * t.avgU, score: (t) => t.busyU / (6 * t.avgU), proof: (t) => tr('p.blitz', num(t.busyU)), progress: (t) => gN(t.busyU, Math.max(120, Math.ceil(6 * t.avgU)), 'msgs', 'busyDay') },

  // ---- 第二批（0.1.3）。比例类的分数照旧是「实际 ÷ 门槛」；没有上限的数（钱、模型个数、帮手、断档天数）开平方，
  //      免得重度用户的大数字把别的称号全压住。门槛按本机真实数据和演示数据定，见 README「年度称号」 ----
  // 按官方价折合 2 万元以上
  { id: 'whale', need: (t) => t.cny >= 20000, score: (t) => Math.sqrt(t.cny / 20000), proof: (t) => tr('p.whale', money(t.cny)), progress: (t) => ({ cur: t.cny, need: 20000, k: 'money', v: money(20000 - t.cny) }) },
  // 正经用过（每个至少 30 次回复）8 个以上的模型
  { id: 'hopper', need: (t) => t.nModels >= 8, score: (t) => Math.sqrt(t.nModels / 8), proof: (t) => tr('p.hopper', t.nModels), progress: (t) => gN(t.nModels, 8, 'models') },
  // 明明用过别的模型，95% 的回复还是同一个；至少 50 个会话
  { id: 'loyal', need: (t) => t.sessions >= 50 && t.modelsSeen >= 2 && t.topModel >= 0.95, score: (t) => t.topModel / 0.95, proof: (t) => tr('p.loyal', pct(t.topModel)), progress: (t) => (t.sessions < 50 ? gN(t.sessions, 50, 'ses') : t.modelsSeen < 2 ? gT(0, 1, 'oneModel') : gP(t.topModel, 0.95, 'topModel')) },
  // 派帮手（子代理）至少 300 次，平均每个会话 2 个以上
  { id: 'contractor', need: (t) => t.agentN >= 300 && t.sessions > 0 && t.agentN / t.sessions >= 2, score: (t) => Math.sqrt(t.agentN / t.sessions / 2), proof: (t) => tr('p.contractor', num(t.agentN), (t.agentN / t.sessions).toFixed(1).replace(/\.0$/, '')), progress: (t) => gN(t.agentN, Math.max(300, 2 * t.sessions), 'helpers') },
  // 整句只有「继续」：至少 60 次，占全部消息一成以上
  { id: 'cont', need: (t) => t.contN >= 60 && t.u > 0 && t.contN / t.u >= 0.1, score: (t) => t.contN / t.u / 0.1, proof: (t) => tr('p.cont', num(t.contN)), progress: (t) => gN(t.contN, Math.max(60, Math.ceil(0.1 * t.u)), 'times') },
  // 「算了」「我自己来」：至少 15 次，每 100 条消息就有一条
  { id: 'giveup', need: (t) => t.giveupN >= 15 && t.u > 0 && t.giveupN / t.u >= 0.01, score: (t) => t.giveupN / t.u / 0.01, proof: (t) => tr('p.giveup', num(t.giveupN)), progress: (t) => gN(t.giveupN, Math.max(15, Math.ceil(0.01 * t.u)), 'times') },
  // 问「为什么」：至少 60 次，占消息 16% 以上
  { id: 'why', need: (t) => t.whyN >= 60 && t.u > 0 && t.whyN / t.u >= 0.16, score: (t) => t.whyN / t.u / 0.16, proof: (t) => tr('p.why', pct(t.whyN / t.u)), progress: (t) => gN(t.whyN, Math.max(60, Math.ceil(0.16 * t.u)), 'times') },
  // 「帮我」：发过 100 条以上，35% 以上带着它
  { id: 'delegator', need: (t) => t.u >= 100 && t.helpN / t.u >= 0.35, score: (t) => t.helpN / t.u / 0.35, proof: (t) => tr('p.delegator', pct(t.helpN / t.u)), progress: (t) => (t.u < 100 ? gN(t.u, 100, 'msgs') : gN(t.helpN, Math.ceil(0.35 * t.u), 'times')) },
  // 删的行比加的多：至少删 2000 行、加过 1000 行
  { id: 'minus', need: (t) => t.del >= 2000 && t.add >= 1000 && t.del > t.add, score: (t) => Math.min(2, t.del / t.add), proof: (t) => tr('p.minus', num(t.del), num(t.del - t.add)), progress: (t) => (t.add < 1000 ? gN(t.add, 1000, 'lines', 'added') : gN(t.del, Math.max(2000, t.add + 1), 'lines', 'deleted')) },
  // rm、git reset、git clean 这类：至少 50 次，占全部命令 4% 以上
  { id: 'rmrf', need: (t) => t.rmN >= 50 && t.cmdAll > 0 && t.rmN / t.cmdAll >= 0.04, score: (t) => t.rmN / t.cmdAll / 0.04, proof: (t) => tr('p.rmrf', num(t.rmN)), progress: (t) => gN(t.rmN, Math.max(50, Math.ceil(0.04 * t.cmdAll)), 'times') },
  // 读和搜占动手六成以上，改和写不到 5%；至少动手 200 次
  { id: 'reader', need: (t) => t.tool >= 200 && t.readShare >= 0.6 && t.editShare <= 0.05, score: (t) => t.readShare / 0.6, proof: (t) => tr('p.reader', num(t.readN), num(t.editN)), progress: (t) => (t.tool < 200 ? gN(t.tool, 200, 'times', 'tool') : t.readShare < 0.6 ? gP(t.readShare, 0.6, 'readShare') : gT(0, 1, 'tooMuchEdit')) },
  // ssh、docker、kubectl 这类：至少 50 次，占全部命令 15% 以上
  { id: 'ops', need: (t) => t.opsN >= 50 && t.opsShare >= 0.15, score: (t) => t.opsShare / 0.15, proof: (t) => tr('p.ops', pct(t.opsShare)), progress: (t) => gN(t.opsN, Math.max(50, Math.ceil(0.15 * t.cmdAll)), 'times') },
  // 替你上网查：至少 150 次，占动手两成以上
  { id: 'web', need: (t) => t.webN >= 150 && t.webShare >= 0.2, score: (t) => t.webShare / 0.2, proof: (t) => tr('p.web', num(t.webN)), progress: (t) => gN(t.webN, Math.max(150, Math.ceil(0.2 * t.tool)), 'times') },
  // 开工 30 天以上，八成的日子守着同一个项目
  { id: 'monk', need: (t) => t.days >= 30 && t.projShare >= 0.8, score: (t) => t.projShare / 0.8, proof: (t) => tr('p.monk', t.days, pct(t.projShare)), progress: (t) => (t.days < 30 ? gN(t.days, 30, 'days') : gP(t.projShare, 0.8, 'monk')) },
  // 200 个会话以上，平均每个只说 3 句以内
  { id: 'fresh', need: (t) => t.sessions >= 200 && t.perSes > 0 && t.perSes <= 3, score: (t) => Math.min(2, 3 / t.perSes), proof: (t) => tr('p.fresh', num(t.sessions), t.perSes.toFixed(1).replace(/\.0$/, '')), progress: (t) => (t.sessions < 200 ? gN(t.sessions, 200, 'ses') : gT(3, t.perSes, 'fewer', (t.perSes - 3).toFixed(1))) },
  // 晚 11 点到凌晨 3 点说完最后一句，它又自己干了半小时以上：至少 5 次
  { id: 'overnight', need: (t) => t.overnight >= 5, score: (t) => Math.sqrt(t.overnight / 5), proof: (t) => tr('p.overnight', t.overnight), progress: (t) => gN(t.overnight, 5, 'nights') },
  // 中间断了 30 天以上，回来头 7 天就来了 3 天以上
  { id: 'comeback', need: (t) => t.gap >= 30 && t.gapAfter >= 3, score: (t) => Math.sqrt(t.gap / 30), proof: (t) => tr('p.comeback', t.gap, t.gapAfter), progress: (t) => (t.gap < 30 ? gN(t.gap, 30, 'days', 'gap') : gN(t.gapAfter, 3, 'days', 'after')) },
  // 某个月的消息是之前月均的 4 倍以上，而且那个月至少 200 条
  // ---- 第三批（0.1.5） ----
  // 会话 30 个以上，65% 以上的会话里 AI 一次手都没动（只数记得下动手的那几家，网页聊天那几家不算）
  { id: 'duck', need: (t) => t.quietOf >= 30 && t.quietShare >= 0.65, score: (t) => t.quietShare / 0.65, proof: (t) => tr('p.duck', pct(t.quietShare)), progress: (t) => (t.quietOf < 30 ? gN(t.quietOf, 30, 'ses') : gP(t.quietShare, 0.65, 'duck')) },
  // 你亲手打的自然语言（剔掉代码、路径、长串）里汉字占 35%～65%，汉字加英文词 5000 以上；越接近一半一半分越高（1～1.3）
  { id: 'bilingual', need: (t) => t.nlN >= 5000 && t.hanShare >= 0.35 && t.hanShare <= 0.65, score: (t) => 1 + 0.3 * (1 - Math.abs(t.hanShare - 0.5) / 0.15), proof: (t) => tr('p.bilingual', pct(t.hanShare), pct(1 - t.hanShare)), progress: (t) => (t.nlN < 5000 ? gN(t.nlN, 5000, 'words') : t.hanShare > 0.65 ? gP(1 - t.hanShare, 0.35, 'latin') : gP(t.hanShare, 0.35, 'han')) },
  // 同一个 10 分钟里给 4 个以上不同的会话发过消息，这样的日子 3 天以上
  { id: 'parallel', need: (t) => t.parPeak >= PAR_N && t.parDays >= 3, score: (t) => Math.sqrt((t.parPeak / PAR_N) * Math.min(3, t.parDays / 3)), proof: (t) => tr('p.parallel', t.parPeak, PAR_N, t.parDays), progress: (t) => (t.parPeak < PAR_N ? gN(t.parPeak, PAR_N, 'ses', 'par') : gN(t.parDays, 3, 'days')) },
  // 法定节假日里来过 5 天以上（美国联邦假日一年才 11、12 天，3 天以上）；这一年没有假日表就不判。
  // 天天来的人假日自然也在，所以分数不按天数涨，按「放过的假里来了几成」给 1～1.5，免得它压住更有个性的称号
  { id: 'holiday', need: (t) => t.holNeed > 0 && t.holN >= t.holNeed, score: (t) => 1 + 0.5 * t.holShare, proof: (t) => tr('p.holiday', t.holN), progress: (t) => (t.holNeed ? gN(t.holN, t.holNeed, 'days') : gT(0, 1, 'noHoliday')) },
  { id: 'surge', need: (t) => t.surge >= 4 && t.surgeU >= 200, score: (t) => Math.sqrt(t.surge / 4), proof: (t) => tr('p.surge', monthName(t.surgeM - 1), t.surge >= 10 ? Math.round(t.surge) : t.surge.toFixed(1).replace(/\.0$/, '')), progress: (t) => (t.surge < 4 ? gD(t.surge, 4, 'x', 'surge') : gN(t.surgeU, 200, 'msgs')) },
];
// 多家 AI 才有的那个
export const balanceOK = (mix) => !!(mix && mix.list.length >= 3 && mix.list[0].share < 0.5);

const named = (x) => ({ ...x, name: tr('t.' + x.id), quip: tr('q.' + x.id) });

// 判词和证据说的是不是一回事（「一个文件，改到包浆」和「一个文件改了 225 次」）：
// 中文有 3 个字以上连着一样，英文有两个以上的实词一样，就算重复。称号下面只留判词一行。
const STOP_EN = new Set(['the', 'and', 'you', 'your', 'for', 'with', 'into', 'are', 'was', 'its', 'than', 'per']);
export function sameMeaning(a, b) {
  const x = String(a || '').replace(/[{}]/g, '');
  const y = String(b || '').replace(/[{}]/g, '');
  if (!x || !y) return false;
  const han = /[\u4e00-\u9fff]{3,}/g;
  for (const run of x.match(han) || []) for (let i = 0; i + 3 <= run.length; i++) if (y.includes(run.slice(i, i + 3))) return true;
  const words = (s) => new Set((s.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP_EN.has(w)));
  const wy = words(y);
  let n = 0;
  for (const w of words(x)) if (wy.has(w)) n++;
  return n >= 2;
}

export function pickTitles(S, mix = null, elapsed = 0) {
  const t = traits(S, elapsed);
  const pass = TITLES.filter((x) => x.need(t)).map((x) => named({ id: x.id, clock: !!x.clock, s: x.score(t), proof: x.proof(t) }));
  if (balanceOK(mix)) pass.push(named({ id: 'balance', s: 1.3, proof: tr('p.balance', mix.list.length, pct(mix.list[0].share)) }));
  pass.sort((a, b) => b.s - a.s);
  const clock = pass.find((x) => x.clock) || null;
  let main = pass[0];
  if (!main || S.activeDays < 3) main = S.activeDays < 30 ? named({ id: 'light', proof: tr('p.light', S.activeDays) }) : named({ id: 'steady', proof: tr('p.steady', ((S.activeDays / daysInYear(S.year)) * 7).toFixed(1)) });
  // 证据和判词重复时，称号下面只留判词（证据里的数在别的卡片上都有）
  if (sameMeaning(main.quip, main.proof)) main = { ...main, proof: '' };
  return { main, clock, traits: t, all: pass.map((x) => x.name) };
}

// ---------- 口头禅 ----------
// 0.1.10 起口头禅是「你在句子里反复出现的说法」（S.sayings：[片段, 出现在几天里, 一共几次]，按天数排，见 stats.js 的 sayingsTop），
// kind: 'say'，带 days。没有这份数据（旧版导出、旧缓存）或者最多的那个说法不到 3 天、不到 5 次，退回旧的：
// kind：'phrase' 整句短话（S.phrases，一整条消息就这一句）/ 'word' 常用词（S.words，句子里出现的单个词）。
// 几种的数不是一回事（「文件」在句子里出现 259 次，不等于你说了 259 次「文件」），
// 所以口头禅页的第二三名、猜一猜的另两个选项只从同一种里挑（见 sameKind）
export const SAY_MIN_DAYS = 3;
export const SAY_MIN_N = 5;
export function catchphrase(S) {
  const say = (S.sayings || [])[0];
  if (say && say[1] >= SAY_MIN_DAYS && say[2] >= SAY_MIN_N) return { text: say[0], n: say[2], days: say[1], kind: 'say' };
  const phrase = (S.phrases || []).find(([, n]) => n >= 5);
  const word = (S.words || [])[0];
  if (phrase && (!word || phrase[1] * 3 >= word[1])) return { text: phrase[0], n: phrase[1], kind: 'phrase' };
  if (word) return { text: word[0], n: word[1], kind: 'word' };
  if (S.phrases && S.phrases[0]) return { text: S.phrases[0][0], n: S.phrases[0][1], kind: 'phrase' };
  return null;
}
// 和口头禅同一种的候选，[文字, 次数, 天数]：说法按天数从多到少（天数不超过第一名），旧的两种按次数从多到少（次数不超过第一名）
export function sameKind(S, cp) {
  if (!cp) return [];
  if (cp.kind === 'say') return (S.sayings || []).filter(([, d]) => d <= cp.days).map(([s, d, n]) => [s, n, d]);
  return ((cp.kind === 'word' ? S.words : S.phrases) || []).filter(([, n]) => n <= cp.n).slice().sort((a, b) => b[1] - a[1]);
}
// 口头禅一个数的写法：说法写「N 天里说过，一共 M 次」，旧的两种写「M 次」（brace：大数字要不要加 {} 强调）
export function catchCount(cp, brace = true) {
  if (!cp) return '';
  const s = cp.days != null ? tr('ct.lineD', num(cp.days), num(cp.n)) : tr('ct.line', num(cp.n));
  return brace ? s : s.replace(/[{}]/g, '');
}

// 今年的主力是哪天换上的：最后一段「当月主力」的那个模型第一次出现的日子（年初就在用的不算换）
function switchDay(S, clock) {
  const last = S.modelByMonth.filter(Boolean).pop();
  const m = last && S.models.find((x) => x.name === last);
  if (!m || !m.t0 || !clock) return null;
  const p = clock.parts(m.t0);
  if (p.y !== S.year || p.key <= (S.firstDay || '') || +p.key.slice(5, 7) === 1) return null;
  return { model: prettyModel(m.name), day: mdOf(p.key) };
}

// 最忙那天在忙什么：项目名（用户自己的内容，标 priv），没有项目就写用了哪几家、几个会话；
// 再写那一天一共忙了多久（所有会话、所有工具里隔不到 5 分钟的动静连成段，按 1 分钟一格取并集，几个窗口同时开着只算一次），
// 和中间最长歇了多久、从几点到几点（第一格到最后一格之间最长的空档）；没有像样的空档（不到 1 小时）就写第一条、最后一条动静是几点。
// 按天的口径和别的按天统计一样（当地时间，零点分天）。旧版导出并进来、不知道忙了几格的日子，「一共忙了」那行不写，起止照写
function busyFacts(b, clock) {
  const out = [];
  if (b.projs && b.projs.length) out.push([tr('f.busyOn'), b.projs.join(getLang() === 'en' ? ', ' : '、'), true]);
  else if (b.nSes) {
    const names = (b.ais || []).map((id) => brandText(id, getLang()).name);
    out.push([tr('f.busyOn'), names.length ? tr('f.busyAIs', names.join(getLang() === 'en' ? ', ' : '、'), b.nSes) : tr('u.sessions', b.nSes)]);
  }
  // 这天主要是从输入历史找回来的（详细记录已清，只剩你说的话）：忙了多久、歇了多久都会严重偏短，不写，换一句直白的说明
  if (b.lost) {
    out.push([tr('f.lost'), tr('f.lostV')]);
    return out;
  }
  const d = dayBusy(b, clock);
  if (d && d.hrs) out.push([tr('f.busyHrs'), tr('f.busyHrsV', d.hrs)]);
  if (d && d.gap) out.push([tr('f.gap'), tr('f.gapV', d.gap.hrs, d.gap.from, d.gap.to)]);
  else if (d) out.push([tr('f.busyFrom'), tr('f.busyFromV', d.from, d.to)]);
  return out;
}

// 中间歇够 1 小时才算「像样的空档」
export const GAP_MIN_SLOTS = 60 / SLOT_MIN;
const slotClock = (i) => clockWord(Math.floor((i * SLOT_MIN) / 60), (i * SLOT_MIN) % 60);
// 那一天忙了多久、中间最长歇了多久（几点到几点）、第一条和最后一条动静是几点，同一个口径（终端、网页、数字自查都用这一份）。
// 空档的起止是格子的边：最后一格忙完的时刻 → 下一格开始忙的时刻，所以「歇了多久」正好是这两个钟点相减
export function dayBusy(b, clock) {
  if (!b || !clock || !(b.t1 >= b.t0)) return null;
  const a = clock.parts(b.t0);
  const z = clock.parts(b.t1);
  const g = b.gap && b.gap.z - b.gap.a >= GAP_MIN_SLOTS ? b.gap : null;
  return {
    hrs: b.busy > 0 ? hoursOf(b.busy) : '',
    gap: g ? { ms: (g.z - g.a) * SLOT_MIN * 60000, hrs: hoursOf((g.z - g.a) * SLOT_MIN * 60000), from: slotClock(g.a), to: slotClock(g.z) } : null,
    from: clockWord(a.h, a.min),
    to: clockWord(z.h, z.min),
  };
}

// ---------- 一本（一家或聚合版）的全部卡片 ----------
// opts: { mix 聚合版才有, clock 时区换算, elapsed 今年过去了几天, prices, costParts 聚合版每家的金额 }
export function buildCards(S, { mix = null, clock = null, elapsed = 0, prices = null, costParts = null, machines = 1 } = {}) {
  const T = S.totals;
  const cards = [];
  const titles = pickTitles(S, mix, elapsed);
  const cp = catchphrase(S);
  const thin = S.activeDays < 3 || T.u + T.a < 10;
  const days = daysInYear(S.year);
  const passed = Math.max(S.activeDays, Math.min(days, elapsed || days));
  const cost = S.cost && S.cost.priced && S.cost.cny >= 1 ? S.cost.cny : 0;
  const top = mix ? mix.list[0] : null;
  const model0 = S.models[0] && S.models[0].a > 0 ? S.models[0] : null;

  // 1 封面：一个大数字（你发了多少条消息），一条全年波形（一周一根），出勤一句；会话、开工天数分开写。
  //   不写称号、不写最晚收工（后面有揭晓和那一夜，不剧透）
  const days0 = S.activeDays;
  cards.push({
    id: 'cover',
    kicker: machines > 1 ? tr('k.coverN', S.year, machines) : tr('k.cover', S.year),
    big: T.u ? num(T.u) : String(days0),
    unit: T.u ? tr('u.msgUnit') : tr('u.days', days0).replace(/^\S+\s*/, ''),
    kind: 'num',
    roll: true, // 大数字进场时先滚动再定格（终端、网页同一种手感）
    line: tr('overview.line', pct(days0 / passed), passed),
    viz: [
      { type: 'wave' },
      {
        type: 'grid',
        items: [{ k: tr('g.sessions'), v: tr('gv.sessions', num(T.sessions)) }, T.u ? { k: tr('g.days'), v: tr('gv.days', days0) } : { k: tr('g.replies'), v: tr('gv.replies', num(T.a)) }],
      },
    ],
  });

  if (!thin) {
    // 2 各家与模型：聚合版一页里先是各家，再是模型；单家只有模型
    const models = S.models.filter((m) => m.a > 0);
    const sw = model0 ? switchDay(S, clock) : null;
    const swFacts = sw ? [{ type: 'facts', rows: [[tr('f.switch'), tr('f.switchV', sw.model, sw.day)]] }] : [];
    const modelBars = (n, head) => ({ type: 'bars', head, rows: models.slice(0, n).map((m) => ({ label: prettyModel(m.name), value: m.share, text: pct(m.share) })) });
    if (mix && mix.list.length >= 2) {
      cards.push({
        id: 'rank',
        kicker: tr('k.rankBoth'),
        big: top.name,
        kind: 'name',
        line: tr('rank.line', pct(top.share)),
        viz: [{ type: 'bars', rows: mix.list.slice(0, 5).map((s) => ({ label: s.name, value: s.share, text: pct(s.share), ink: inkOf(s.id) })) }, ...(models.length >= 2 ? [modelBars(4, tr('f.modelsHead')), ...swFacts] : model0 ? [{ type: 'facts', rows: [[tr('f.mainModel'), prettyModel(model0.name) + ' · ' + pct(model0.share)]] }] : [])],
      });
    } else if (model0) {
      cards.push({
        id: 'rank',
        kicker: tr('k.rankModel'),
        big: prettyModel(model0.name),
        kind: 'name',
        line: tr('rank.model.line', pct(model0.share)),
        viz: [modelBars(5), ...swFacts],
      });
    }

    // 3 折合费用
    if (cost) {
      let parts = [];
      if (costParts) parts = costParts.filter((p) => p.cny >= 1).map((p) => ({ label: p.name, value: p.cny, text: money(p.cny), ink: inkOf(p.id) }));
      else
        parts = S.models
          .map((m) => {
            const p = priceOf(m.name, prices);
            return p ? { label: prettyModel(m.name), value: usdOf(m, p) * USD_CNY } : null;
          })
          .filter((p) => p && p.value >= 1)
          .map((p) => ({ ...p, text: money(p.value) }));
      parts.sort((a, b) => b.value - a.value);
      cards.push({
        id: 'cost',
        kicker: tr('k.cost'),
        big: money(cost),
        kind: 'num',
        roll: true,
        line: tr('cost.line', money(cost / S.activeDays)),
        note: costNote(S.cost), // 怎么估的、哪些认不出价钱：缩成一句脚注
        viz: parts.length >= 2 ? [{ type: 'bars', rows: parts.slice(0, 4) }] : [],
      });
    }

    // 4 最忙的一天：热力图 + 那天在忙什么；最拼的一周、最拼的一个月并进来写一行（按 ISO 周、按月数消息）
    if (S.busiest) {
      const b = S.busiest;
      const facts = busyFacts(b, clock);
      const pw = S.peakWeek;
      const pm = S.peakMonth;
      if (pw && pm && pw.u >= 20) facts.push([tr('f.peak'), tr('f.peakV', pw.no, num(pw.u), timesText(pw.x), monthName(pm.m - 1), num(pm.u))]);
      cards.push({
        id: 'heat',
        kicker: tr('k.heat'),
        big: mdOf(b.key),
        digits: +b.key.slice(5, 7) + '/' + +b.key.slice(8, 10), // 终端大号数字用：英文的「Oct 15」画不成点阵，中英文都画成 10/15
        kind: 'num',
        line: b.u ? tr('heat.lineU', num(b.u)) : tr('heat.lineA', num(b.a)),
        viz: [{ type: 'heat', mark: dayIndex(b.key) }, ...(facts.length ? [{ type: 'facts', rows: facts }] : [])],
      });
    }

    // 7 项目榜
    const projs = S.projects.filter((p) => p.name !== '主目录');
    if (projs.length >= 2) {
      cards.push({
        id: 'projects',
        kicker: tr('k.projects'),
        big: clean(projs[0].name),
        kind: 'name',
        priv: true,
        line: tr('projects.line', projs[0].days, T.projects),
        viz: [{ type: 'bars', priv: true, rows: projs.slice(0, 5).map((p) => ({ label: clean(p.name), value: p.days, text: tr('u.days', p.days) })) }],
      });
    }

    // 8 命令榜 + 动手方式
    if (T.tool >= 20) {
      const cmds = S.cmds.slice(0, 5);
      const groups = cmdGroups(S.cmds).slice(0, 5);
      const acts = S.acts.filter(([k]) => k !== 'other');
      cards.push({
        id: 'commands',
        kicker: cmds.length ? tr('k.commands') : tr('k.hands'),
        big: cmds.length ? cmds[0][0] : actName((acts[0] || ['other'])[0]) || tr('k.hands'),
        kind: 'name',
        line: tr('commands.line', num(T.tool)),
        viz: groups.length >= 2 ? [{ type: 'bars', rows: groups.map((g) => ({ label: g.name, value: g.n, text: '×' + num(g.n), note: g.note })) }] : [],
      });
    }

    // 8½ 砸得最狠的文件：改动次数最多的那个（只写文件名，不写路径）
    const files = S.topFiles || [];
    if (files[0] && files[0].n >= 5) {
      const f = files[0];
      const dup = new Set(files.map((x) => x.name)).size < files.length;
      const facts = [];
      if (f.proj && f.proj !== '主目录') facts.push([tr('f.fileProj'), f.proj, true]);
      facts.push([tr('f.fileLines'), tr('f.fileLinesV', num(f.add), num(f.del))]);
      cards.push({
        id: 'file',
        kicker: tr('k.file'),
        big: f.name,
        kind: 'name',
        priv: true,
        line: tr('file.line', num(f.n)),
        viz: [{ type: 'facts', rows: facts }, ...(files.length >= 3 ? [{ type: 'bars', priv: true, rows: files.slice(0, 3).map((x) => ({ label: dup && x.proj ? x.name + ' · ' + x.proj : x.name, value: x.n, text: '×' + num(x.n) })) }] : [])],
      });
    }

    // 9 你说 vs 它回：你亲手打的字估成 token，对比它回给你的输出 token
    const said = S.said;
    if ((said && said.ratio) || (T.uchars >= 200 && T.chars >= 200)) {
      const facts = [];
      let big;
      let line;
      if (said && said.ratio) {
        big = ratioText(said.ratio).replace(/ /g, '');
        // 和大字、成绩单同一个写法（ratioText：上千带逗号）
        line = tr('versus.line', ratioText(said.ratio).replace('1 : ', ''));
        facts.push([tr('f.youSaid'), tr('u.estTokens', num(said.you))]);
        facts.push([tr('f.itSaid'), tr('u.tokens', num(said.it))]);
      } else {
        const r = T.chars / T.uchars;
        big = ratioText(r).replace(/ /g, '');
        line = tr('versus.lineChars', num(T.uchars), num(T.chars));
      }
      cards.push({
        id: 'versus',
        kicker: tr('k.versus'),
        big,
        kind: 'num',
        line,
        viz: facts.length ? [{ type: 'facts', rows: facts }] : [],
      });
    }
  }

  // 成绩单：网页、文字版都用这一份
  const t = titles.traits;
  const rows = [];
  if (T.u) rows.push({ id: 'msgs', k: tr('s.msgs'), v: tr('gv.prompts', num(T.u)) });
  rows.push({ id: 'sessions', k: tr('s.sessions'), v: tr('s.sessionsV', num(T.sessions), hoursNum(T.activeMs)) });
  rows.push({ id: 'days', k: tr('s.days'), v: tr('u.days', S.activeDays) });
  if (S.said && S.said.ratio) rows.push({ id: 'said', k: tr('s.said'), v: tr('s.saidV', num(S.said.you), num(S.said.it), ratioText(S.said.ratio).replace(/ /g, '')), said: true });
  else if (S.said && S.said.you >= 20) rows.push({ id: 'said', k: tr('s.said'), v: tr('u.estTokens', num(S.said.you)), said: true });
  if (T.tokens) rows.push({ id: 'tokens', k: tr('s.tokens'), v: tr('tok.incl', num(T.tokens)) });
  if (cost) rows.push({ id: 'cost', k: tr('s.cost'), v: money(cost) });
  if (top && mix.list.length >= 2) rows.push({ id: 'main', k: tr('s.main'), v: `${top.name} ${pct(top.share)}` + (model0 ? ' · ' + prettyModel(model0.name) : '') });
  else if (model0) rows.push({ id: 'model', k: tr('s.model'), v: prettyModel(model0.name) + ' ' + pct(model0.share) }); // 和文字版、分享图的「主力」同一个占比
  if (S.busiest) rows.push({ id: 'busiest', k: tr('s.busiest'), v: mdOf(S.busiest.key) + (S.busiest.u ? ' · ' + tr('u.prompts', num(S.busiest.u)) : '') });
  if (S.streak.len >= 2) rows.push({ id: 'streak', k: tr('s.streak'), v: tr('u.days', S.streak.len) });
  if (S.late && S.late.key) rows.push({ id: 'late', k: tr('s.late'), v: tr('s.lateV', clockWord(S.late.h, S.late.min), mdOf(S.late.key)) });
  rows.push({ id: 'title', k: tr('s.title'), v: titles.main.name, hi: true });

  // 10 年度称号 + 汇总
  cards.push({
    id: 'title',
    kicker: tr('k.title'),
    big: titles.main.name,
    kind: 'name',
    tid: titles.main.id, // 现在是哪一个（换称号以后跟着换）；揭晓完再按一下列出「你还点亮了这几个」（choices 在 story.js 里加）
    quip: titles.main.quip,
    line: titles.main.proof,
    viz: [],
  });

  return { cards, summary: { rows }, title: titles.main, clockTitle: titles.clock, catchphrase: cp, dates: { first: dateOf(S.firstDay), last: dateOf(S.lastDay) } };
}
