// 把累加好的原始统计（shard）整理成「讲故事要用的数」。浏览器和 Node 都能跑。

import { dayIndex, daysInYear, keyOfIndex } from './time.js';
import { rankSayings, topN } from './text.js';
import { costOf, priceOf, USD_CNY, usdOf } from './price.js';
import { HOLIDAY_NEED, holidaysOf } from './holidays.js';
import { busyMs, busySpan } from './shard.js';

// 按一年的先后排：一二月是年初，十二月是岁末，不把它们拼成一个「冬」放到最后
const SEASONS = [
  { id: 'early', name: '年初', span: '1–2 月', months: [1, 2] },
  { id: 'spring', name: '春', span: '3–5 月', months: [3, 4, 5] },
  { id: 'summer', name: '夏', span: '6–8 月', months: [6, 7, 8] },
  { id: 'autumn', name: '秋', span: '9–11 月', months: [9, 10, 11] },
  { id: 'late', name: '岁末', span: '12 月', months: [12] },
];

// 项目路径 → 好认的名字
export function projName(key) {
  if (!key) return '';
  const parts = key.split('/').filter(Boolean);
  if (!parts.length) return key;
  const last = parts[parts.length - 1];
  // 用户主目录：C:/Users/x 或 /home/x 或 /Users/x
  if (parts.length <= 3 && /^(users|home)$/i.test(parts[parts.length - 2] || '')) return '主目录';
  if (parts.length === 1) return last;
  if (/^[\d._-]{1,4}$/.test(last) || /^[\x00-\x7f]{1,2}$/.test(last)) return parts[parts.length - 2] + '/' + last;
  return last;
}

function hourColor(hours) {
  // 六个时段各占多少
  const band = (a, b) => {
    let s = 0;
    for (let h = a; h < b; h++) s += hours[h];
    return s;
  };
  const total = hours.reduce((a, b) => a + b, 0) || 1;
  const bands = [
    { id: 'dawn', name: '凌晨', span: '0–5 点', n: band(0, 5), color: '墨青', hex: '#3d5a6c', soft: '#dfe8ec', word: '万籁俱寂的时候，你还醒着' },
    { id: 'morning', name: '清晨', span: '5–9 点', n: band(5, 9), color: '鹅黄', hex: '#c9a227', soft: '#f6efd3', word: '天刚亮，你就开工了' },
    { id: 'forenoon', name: '上午', span: '9–12 点', n: band(9, 12), color: '青瓷', hex: '#5f9e8f', soft: '#e0efea', word: '脑子最清楚的时候，留给了正事' },
    { id: 'afternoon', name: '午后', span: '12–18 点', n: band(12, 18), color: '琥珀', hex: '#c0803a', soft: '#f5e8d6', word: '漫长的下午，一件一件往前推' },
    { id: 'evening', name: '傍晚', span: '18–22 点', n: band(18, 22), color: '胭脂', hex: '#b5556b', soft: '#f5e1e5', word: '别人下班了，你的事才开始' },
    { id: 'night', name: '深夜', span: '22–24 点', n: band(22, 24), color: '黛蓝', hex: '#44527e', soft: '#e1e4f0', word: '夜深了，想法反而多起来' },
  ];
  // 按每小时的密度比，时段长短不一样
  const len = { dawn: 5, morning: 4, forenoon: 3, afternoon: 6, evening: 4, night: 2 };
  let best = bands[0];
  for (const b of bands) {
    b.share = b.n / total;
    b.density = b.n / len[b.id];
    if (b.density > best.density) best = b;
  }
  return { bands, top: best };
}

// 文件路径只留文件名（分享、界面都不露完整路径）
export function baseName(f) {
  const s = String(f || '').replace(/\\/g, '/');
  return s.slice(s.lastIndexOf('/') + 1);
}

// 改得最多的几个文件：按改动次数排，一样多再看增删行数
export function topFiles(files, n = 5) {
  return Object.keys(files || {})
    .map((k) => {
      const v = files[k];
      const a = Array.isArray(v) ? v : [v, 0, 0, ''];
      return { name: baseName(k), n: a[0], add: a[1], del: a[2], proj: projName(a[3]) };
    })
    .filter((f) => f.name && f.n > 0)
    .sort((a, b) => b.n - a.n || b.add + b.del - (a.add + a.del))
    .slice(0, n);
}

// 口头禅（0.1.10 起）：你在句子里反复出现的说法，按「出现在多少天里」排（见 text.js 的 rankSayings）。
// 你自己的项目名、改过的文件名（去掉扩展名）不算：片段和名字互相包含就跳过。返回 [[片段, 天数, 次数], ...]
export function sayingsTop(sh, n = 20) {
  const say = sh.say || {};
  const names = new Set();
  const addName = (x) => {
    const t = String(x || '').toLowerCase().replace(/\.[a-z0-9]{1,6}$/, '');
    for (const part of t.split(/[\s/_.-]+/)) if (part.length >= 2) names.add(part);
    if (t.length >= 2) names.add(t);
  };
  for (const k in sh.projects || {}) {
    addName(projName(k));
    addName(baseName(k));
  }
  const files = Object.keys(sh.files || {});
  files.sort((a, b) => sh.files[b][0] - sh.files[a][0]);
  for (const f of files.slice(0, 3000)) addName(baseName(f));
  names.delete('主目录');
  const list = [...names];
  // 名字是英文单词的，按整词比（项目叫 app，不挡 happy）；汉字直接看包含
  const hit = (s) => list.some((x) => (/[一-鿿]/.test(x) ? s.includes(x) || (x.length >= 2 && x.includes(s)) : (' ' + s + ' ').includes(' ' + x + ' ')));
  const entries = Object.keys(say).map((k) => [k, say[k].length - 1, say[k][0]]);
  return rankSayings(entries, { exclude: hit, top: n });
}

// 这一天主要是找回来的记录：你那天发的消息有一半以上是从输入历史里找回来的（详细记录已经清掉，只剩你说的话，没有回复和动手）。
// 这种日子的忙碌格子只是你一句句话那几分钟，「一共忙了 X 小时」「中间最长歇了」会严重偏短，最忙那页不写这两行，换一句说明。
// 全年忙碌时长照旧把这些格子算进去（不重复算，也不扣掉）
export const lostDay = (d) => !!(d && d.hu > 0 && d.hu * 2 > d.u);

// clock：时区换算（算最忙那天的会话、最晚收工是哪天用），可以不给
// holiday：用哪一套法定节假日（'cn' 中国 / 'intl' 美国联邦假日，见 holidays.js），不给就不算
export function buildStats(sh, { year, name, full, prices = null, clock = null, holiday = null }) {
  const nDays = daysInYear(year);
  const cal = new Array(nDays).fill(0); // 每天的动静（人说的话 + AI 的回复和动手折算）
  const calU = new Array(nDays).fill(0);
  const months = Array.from({ length: 12 }, () => ({ u: 0, a: 0, tool: 0, out: 0, days: 0, score: 0 }));
  let busiest = null;
  const anyU = sh.n.u > 0; // 这一本有没有你的消息记录（只记得下回复的来源没有）
  let nightDays = 0;
  // 每天忙了几分钟（按会话把隔不到 5 分钟的动静连成段，1 分钟一格取并集，见 shard.js）；全年时长就是这些加起来。有一天不知道（旧导出并进来的）就整年退回按会话相加
  const calBusy = new Array(nDays).fill(0);
  let busyKnown = true;
  // 只有后台程序或子代理在跑的日子不算「来过」
  const dayKeys = Object.keys(sh.days)
    .filter((k) => sh.days[k].own)
    .sort();
  for (const key of dayKeys) {
    const d = sh.days[key];
    const idx = dayIndex(key);
    const score = d.u * 3 + d.a + d.tool * 0.5;
    cal[idx] = Math.round(score);
    calU[idx] = d.u;
    const m = months[+key.slice(5, 7) - 1];
    m.u += d.u;
    m.a += d.a;
    m.tool += d.tool;
    m.out += d.out;
    m.days++;
    m.score += score;
    if (d.night) nightDays++;
    if (Array.isArray(d.bm)) calBusy[idx] = busyMs(d.bm) / 60000;
    else busyKnown = false;
    // 最忙的一天按「你发的消息」挑：这一本有你的消息记录，就挑你发得最多的那天，一样多看那天忙了几分钟（忙碌格子本来就不算子代理），再一样取早的。
    // 回复和动手里混着子代理的动静（一天能有几千次），不拿来挑。整本都没有你的消息记录，才退回按回复和动手折算的动静挑
    const busyD = Array.isArray(d.bm) ? busyMs(d.bm) : null;
    const better = !busiest || (anyU ? d.u > busiest.u || (d.u === busiest.u && (busyD || 0) > (busiest.busy || 0)) : score > busiest.score);
    if (better) busiest = { key, score, u: d.u, a: d.a, tool: d.tool, t0: d.t0, t1: d.t1, busy: busyD, hu: d.hu || 0, lost: lostDay(d) };
  }
  // 热力图的深浅和挑最忙那天同一个量：有你的消息记录，就按每天你发了几条分档（来过但那天没开口的，比如续接的会话自己在跑，记最浅一档）；
  // 没有就按动静。cal 还是「哪天来过」、连续几天、各家占比用的那份，不动
  const heat = anyU ? cal.map((x, i) => (calU[i] > 0 ? calU[i] : x > 0 ? 0.5 : 0)) : cal.slice();

  // 最长连续
  let streak = { len: 0, from: '', to: '' };
  let run = 0;
  for (let i = 0; i < nDays; i++) {
    if (cal[i] > 0) {
      run++;
      if (run > streak.len) streak = { len: run, from: keyOfIndex(year, i - run + 1), to: keyOfIndex(year, i) };
    } else run = 0;
  }

  // 会话
  const ses = Object.values(sh.sessions);
  const real = ses.filter((s) => (anyU ? s.u > 0 : s.a > 0 || s.u > 0));
  let longestSes = null;
  let chattiest = null;
  let sesMs = 0;
  for (const s of real) {
    sesMs += s.act;
    if (!longestSes || s.act > longestSes.act) longestSes = s;
    if (!chattiest || s.u > chattiest.u) chattiest = s;
  }
  // 全年一共忙了多久（0.1.9）：每天的忙碌格子加起来，几个窗口、几家、几台电脑同时开着只算一次，和「最忙的一天」同一个口径。
  // 不知道格子的（旧缓存、旧版导出并进来的）退回各会话时长相加（并行的窗口会重复算）
  busyKnown = busyKnown && dayKeys.length > 0;
  const activeMs = busyKnown ? calBusy.reduce((x, y) => x + y, 0) * 60000 : sesMs;
  // 数字自查用：格子并集最多能有多少——所有会话（含没你开口的）干活时长相加，每断开一段多给 1 分钟（孤立一条那 1 格），
  // 每天再多给 1 分钟（过零点正好落在 0 点那一分钟补的那格）。没有并行时全年时长贴着它，有并行只会更少
  let busyCap = dayKeys.length * 60000;
  for (const s of ses) busyCap += s.act + (s.runs || 1) * 60000;
  // 只聊不动手的会话：只在这家记得下「动手」时才算（网页聊天那几家本来就没有动手记录，不算）
  const quiet = sh.n.tool > 0 ? { n: real.filter((s) => !s.tool).length, of: real.length } : { n: 0, of: 0 };
  // 睡前派活：你最后一句话在晚 11 点到凌晨 3 点之间，之后它又自己干了半小时以上
  const overnight = real.filter((s) => s.lu && (s.luh >= 23 || s.luh < 3) && s.t1 - s.lu >= 30 * 60000).length;
  const sesView = (s) => s && { title: s.title, act: s.act, u: s.u, a: s.a, tool: s.tool, t0: s.t0, t1: s.t1, proj: projName(s.cwd) };
  // 最晚收工：所有正经会话里最晚的那次动静（一晚算到早上 6 点，见 shard.js 的 lateScore）。
  // 和会话的结束时刻用同一套事件，所以「最晚收工」不会比同一晚某个会话的结束还早。
  let late = null;
  for (const s of real) if (s.late && (!late || s.late.score > late.score)) late = s.late;
  if (!late && sh.late) late = sh.late; // 旧缓存只有按消息算的那份
  const lastNight = nightOf(late, real, clock);

  // 最忙那天在忙什么：当天消息最多的一两个项目、当天开过几个会话；
  // 那天一共忙了多久（busy：所有会话、所有工具里隔不到 5 分钟的动静连成段，按 1 分钟一格取并集，见 shard.js），第一条和最后一条动静是几点（t0 / t1）。
  // 0.1.9 起不再写「那天最长的会话」：续接的会话起止横跨好几天，会话的干活时长是所有天加起来的，不代表那一天
  if (busiest) {
    const key = busiest.key;
    busiest.projs = Object.keys(sh.projects)
      .map((k) => ({ name: projName(k), n: sh.projects[k].days[key] || 0 }))
      .filter((p) => p.n > 0 && p.name && p.name !== '主目录')
      .sort((a, b) => b.n - a.n)
      .slice(0, 2)
      .map((p) => p.name);
    const onDay = clock ? real.filter((s) => s.t1 >= busiest.t0 && s.t0 <= busiest.t1 && (clock.parts(s.t0).key === key || clock.parts(s.t1).key === key)) : [];
    busiest.nSes = onDay.length;
    // 数字自查用：起止都在这一天的会话里，干活时长最长的那个（它整个都算这一天的）。格子按分钟切，每连着的一段最多比干活时长少 1 格，
    // 所以扣掉每段 1 分钟以后，那天忙碌时长一定不比它短
    busiest.soloMax = onDay.filter((s) => clock.parts(s.t0).key === key && clock.parts(s.t1).key === key).reduce((m, s) => Math.max(m, s.act - (s.runs || 1) * 60000), 0);
    // 那天中间最长歇了多久：忙碌格子里第一格到最后一格之间最长的一段空档（格子是当地时间，几点到几点直接从格子换算）
    const sp = busySpan(sh.days[key].bm);
    busiest.gap = sp && sp.gapZ > sp.gapA ? { a: sp.gapA, z: sp.gapZ } : null;
  }

  // 模型
  const totalA = sh.n.a || 1;
  const models = Object.keys(sh.models)
    .map((k) => ({ name: k, a: sh.models[k].a, out: sh.models[k].out, in: sh.models[k].in || 0, cr: sh.models[k].cr || 0, cw: sh.models[k].cw || 0, cw1h: sh.models[k].cw1h || 0, t0: sh.models[k].t0 || 0, m: sh.models[k].m, share: sh.models[k].a / totalA }))
    .sort((a, b) => b.a - a.a);
  const modelByMonth = [];
  for (let i = 0; i < 12; i++) {
    let top = null;
    for (const m of models) if (m.m[i] > 0 && (!top || m.m[i] > top.m[i])) top = m;
    modelByMonth.push(top ? top.name : '');
  }

  // 项目
  const projects = Object.keys(sh.projects)
    .map((k) => {
      const p = sh.projects[k];
      const days = Object.keys(p.days);
      return { key: k, name: projName(k), u: p.u, a: p.a, tool: p.tool, out: p.out, days: days.length, t0: p.t0, t1: p.t1, dayKeys: days };
    })
    .filter((p) => p.name && p.days > 0)
    .sort((a, b) => b.days - a.days || b.u - a.u);
  const seasons = SEASONS.map((se) => {
    let best = null;
    let active = 0;
    for (const p of projects) {
      if (p.name === '主目录') continue;
      let n = 0;
      for (const k of p.dayKeys) if (se.months.includes(+k.slice(5, 7))) n++;
      if (n > 0 && (!best || n > best.days)) best = { name: p.name, days: n };
    }
    for (const mo of se.months) active += months[mo - 1].days;
    return { ...se, top: best, activeDays: active };
  });
  for (const p of projects) delete p.dayKeys;

  // 动手
  const acts = topN(sh.acts || {}, 20);
  const tools = topN(sh.tools, 30);
  const skills = tools.filter(([k]) => k.startsWith('Skill:')).map(([k, v]) => [k.slice(6), v]);
  const mcp = {};
  for (const k in sh.tools) {
    const m = /^mcp__(.+?)__/.exec(k);
    if (m) mcp[m[1]] = (mcp[m[1]] || 0) + sh.tools[k];
  }
  const exts = Object.keys(sh.exts)
    .map((k) => ({ ext: k, n: sh.exts[k].n, add: sh.exts[k].add }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 12);

  // 估算金额：按 CC Switch 的价格折算（用户本机有 CC Switch 价格设置的，用它覆盖），没有令牌数据的就是 0
  const tokens = sh.n.in + sh.n.out + sh.n.cr + sh.n.cw;
  const modelTokens = models.reduce((x, m) => x + m.in + m.out + m.cr + m.cw, 0);
  const cost = costOf(models, tokens - modelTokens, prices);
  cost.unknownNames = cost.unknownNames.slice(0, 12);
  // 每个模型各折合多少（小票上逐行写），认不出价格的记 null
  for (const m of models) {
    const p = m.in + m.out + m.cr + m.cw > 0 ? priceOf(m.name, prices) : null;
    m.cny = p ? usdOf(m, p) * USD_CNY : null;
  }

  const peakHour = sh.hours.indexOf(Math.max(...sh.hours));
  const color = hourColor(sh.hours);

  const firstDay = dayKeys[0] || '';
  const lastDay = dayKeys[dayKeys.length - 1] || '';
  const cmdKind = cmdKindOf(sh.cmds);
  // 真正派出去的帮手（子代理）：只数「派」的那几种工具，等它、问它、关掉它不算
  let spawn = 0;
  for (const k in sh.tools) if (SPAWN.test(k)) spawn += sh.tools[k];
  const comeback = comebackOf(cal);
  const surge = surgeOf(months);
  const weeks = weeksOf(sh.days, dayKeys, year);
  const peakWeek = peakWeekOf(weeks, sh.projects);
  const peakMonth = peakMonthOf(months);
  const par = parOf(sh.par);
  const hol = holidayOf(dayKeys, year, holiday);
  // 周末来了几天、同一个文件一天里最多被改几次（花絮用）
  const weekendDays = dayKeys.filter((k) => {
    const wd = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10))).getUTCDay();
    return wd === 0 || wd === 6;
  }).length;
  const fileDay = fileDayOf(sh.fday);

  // 你说了多少 vs 它回了多少：你这边是按你亲手打的字估的令牌，它那边是记录里的输出令牌。
  // 输入令牌大多是上下文和缓存，不是你说的话，不拿来比。
  const said = saidOf(sh.n.utok || 0, sh.n.out, sh.n.uchars, sh.n.chars);

  return {
    src: sh.src,
    name,
    said,
    full: full || name,
    year,
    totals: {
      u: sh.n.u,
      a: sh.n.a,
      tool: sh.n.tool,
      in: sh.n.in,
      out: sh.n.out,
      cr: sh.n.cr,
      cw: sh.n.cw,
      tokens,
      chars: sh.n.chars,
      uchars: sh.n.uchars,
      utok: Math.round(sh.n.utok || 0),
      han: sh.n.han || 0,
      lat: sh.n.lat || 0,
      add: sh.n.add,
      del: sh.n.del,
      sub: sh.n.sub,
      sessions: real.length,
      activeMs,
      sesMs,
      files: sh.fileCount,
      projects: projects.length,
    },
    cal,
    calU,
    heat,
    calBusy: busyKnown ? calBusy : null,
    busyCap: busyKnown ? busyCap : null,
    months,
    activeDays: dayKeys.length,
    firstDay,
    lastDay,
    streak,
    busiest,
    nightDays,
    hours: sh.hours,
    hoursUTC: sh.hoursUTC,
    wh: sh.wh,
    peakHour,
    color,
    first: sh.first,
    firstGood: sh.firstGood || null,
    nightGood: sh.nightGood || null,
    last: sh.last,
    night: sh.night,
    quiet,
    overnight,
    cmdKind,
    spawn,
    nModels30: models.filter((m) => m.a >= 30).length, // 正经用过（至少 30 次回复）的模型有几个；下面 models 只留前 12 个
    comeback,
    surge,
    weeks,
    peakWeek,
    peakMonth,
    par,
    holiday: hol,
    weekendDays,
    fileDay,
    lastNight,
    late: late ? { t: late.t, score: late.score, h: late.h, min: late.min, key: clock ? clock.parts(late.t).key : '' } : null,
    topFiles: topFiles(sh.files),
    longest: sh.longest,
    longestSes: sesView(longestSes),
    chattiest: sesView(chattiest),
    models: models.slice(0, 12),
    cost,
    modelByMonth,
    projects: projects.slice(0, 12),
    seasons,
    acts,
    tools: tools.filter(([k]) => !k.startsWith('Skill:')).slice(0, 12),
    skills: skills.slice(0, 8),
    mcp: topN(mcp, 8),
    exts,
    cmds: topN(sh.cmds, 20),
    words: topN(sh.words, 40, 3),
    phrases: topN(sh.phrases, 20, 2),
    sayings: sayingsTop(sh),
    mood: sh.mood,
    ever: sh.ever,
    years: sh.years,
    notes: sh.notes || [],
  };
}

// 那一夜回放：最晚收工那一刻（一晚算到早上 6 点，和「最晚收工」「睡前派单王」同一个口径），
// 往回看你最后一句话是几点、之后它又动了几次手。最晚收工不在夜里（晚 10 点到早 6 点）、或者那一刻之前 12 小时里你没开过口，就不算。
// ovn：这一晚是不是也被「睡前派单王」数进去了（同一个会话里你最后一句在晚 11 点到凌晨 3 点、它又干了半小时以上）
export function nightOf(late, sessions, clock) {
  if (!late || !late.lu || !clock || late.lu > late.t || late.t - late.lu > 12 * 3600000) return null;
  if (!(late.h >= 22 || late.h < 6)) return null;
  const n = late.n || [0, 0, 0, 0];
  const a = clock.parts(late.lu);
  const s = (sessions || []).find((x) => x.late === late);
  const ovn = !!(s && s.lu === late.lu && (s.luh >= 23 || s.luh < 3) && s.t1 - s.lu >= 30 * 60000);
  return { t: late.t, h: late.h, min: late.min, key: clock.parts(late.t).key, lu: late.lu, luh: a.h, lumin: a.min, luKey: a.key, n: { read: n[0], edit: n[1], run: n[2], other: n[3] }, tools: n[0] + n[1] + n[2] + n[3], ovn };
}

// 同一个文件同一天里被改得最多的那次：{ n 次数, key 哪天 }
export function fileDayOf(fday) {
  let best = { n: 0, key: '' };
  for (const k in fday || {}) if (fday[k] > best.n) best = { n: fday[k], key: k.slice(0, 10) };
  return best;
}

// 命令按用途数一数（用全部命令，不只前 20 名）：删东西的、运维的、装包的
const RM = /^(rm|rmdir|rd|del|erase|unlink|shred|remove-item|git (reset|clean))$/;
const OPS = /^(ssh|scp|rsync|docker|docker-compose|kubectl|helm|systemctl|journalctl|pm2|nginx|terraform|ansible)( |$)/;
const PKG = /^((npm|pnpm|bun) (install|i|add|ci|uninstall|remove)|yarn( add| install| remove|$)|(pip|pip3|uv) (install|add|sync|pip)|cargo (add|install)|conda (install|create)|poetry (add|install)|brew install|winget install|go get|dotnet add|apt|apt-get)( |$)/;
const SPAWN = /^(Agent|Task|task|spawn_agent|invoke_subagent|spawn_subagent|dispatch_agent|swarm)$/;
export function cmdKindOf(cmds) {
  const k = { all: 0, rm: 0, ops: 0, pkg: 0 };
  for (const c in cmds || {}) {
    const n = cmds[c];
    k.all += n;
    if (RM.test(c)) k.rm += n;
    if (OPS.test(c)) k.ops += n;
    if (PKG.test(c)) k.pkg += n;
  }
  return k;
}

// 最长一次断档（两段开工之间连着几天没来），以及回来后头 7 天来了几天。年初还没开始用、年底已经不用的不算断档。
export function comebackOf(cal) {
  let best = { gap: 0, after: 0 };
  let last = -1;
  for (let i = 0; i < cal.length; i++) {
    if (!(cal[i] > 0)) continue;
    const gap = last >= 0 ? i - last - 1 : 0;
    if (gap > best.gap) {
      let after = 0;
      for (let j = i; j < Math.min(cal.length, i + 7); j++) if (cal[j] > 0) after++;
      best = { gap, after };
    }
    last = i;
  }
  return best;
}

// 哪个月突然起飞：这个月的消息数是之前各月（从第一次用的那个月算起，至少两个月）月均的几倍
export function surgeOf(months) {
  let best = { m: 0, ratio: 0, u: 0 };
  const first = months.findIndex((m) => m.u > 0);
  if (first < 0) return best;
  for (let i = first + 2; i < months.length; i++) {
    const prev = months.slice(first, i);
    const avg = prev.reduce((x, m) => x + m.u, 0) / prev.length;
    const ratio = months[i].u / Math.max(avg, 1);
    if (ratio > best.ratio) best = { m: i + 1, ratio, u: months[i].u };
  }
  return best;
}

// ---------- 按周、按月：最拼的一周、最拼的一个月 ----------
// 'YYYY-MM-DD' 属于 ISO 哪一年的第几周（周一开始；那一周的周四落在哪年就算哪年）
export function isoWeek(key) {
  const d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)));
  const wd = (d.getUTCDay() + 6) % 7; // 0 = 周一
  const thu = new Date(d.getTime() + (3 - wd) * 86400000);
  const y = thu.getUTCFullYear();
  return { y, no: Math.floor((thu.getTime() - Date.UTC(y, 0, 1)) / 86400000 / 7) + 1, wd };
}

// 这一年里的每一周（年头年尾不满一周的照样算一周，只数落在今年的那几天）：{ no 第几周, y ISO 年, from, to 今年里的头尾两天, u 消息数, i0 第一天是今年第几天 }
export function weeksOf(days, dayKeys, year) {
  const n = daysInYear(year);
  const own = new Set(dayKeys);
  const out = [];
  for (let i = 0; i < n; i++) {
    const k = keyOfIndex(year, i);
    const w = isoWeek(k);
    if (!out.length || w.wd === 0) out.push({ no: w.no, y: w.y, from: k, to: k, u: 0, i0: i });
    const cur = out[out.length - 1];
    cur.to = k;
    if (own.has(k) && days[k]) cur.u += days[k].u || 0;
  }
  return out;
}

// 消息最多的那一周；「平常一周」是有消息的那些周的平均。那一周在忙的项目：那七天里消息最多的一两个（不算主目录）
export function peakWeekOf(weeks, projects = {}) {
  const active = weeks.filter((w) => w.u > 0);
  if (active.length < 3) return null;
  let best = active[0];
  for (const w of active) if (w.u > best.u) best = w;
  const avg = active.reduce((x, w) => x + w.u, 0) / active.length;
  const projs = Object.keys(projects)
    .map((k) => {
      let u = 0;
      for (const d in projects[k].days) if (d >= best.from && d <= best.to) u += projects[k].days[d];
      return { name: projName(k), u };
    })
    .filter((p) => p.u > 0 && p.name && p.name !== '主目录')
    .sort((a, b) => b.u - a.u)
    .slice(0, 2)
    .map((p) => p.name);
  return { no: best.no, y: best.y, from: best.from, to: best.to, u: best.u, x: best.u / avg, avg, weeks: active.length, projs };
}

// 消息最多的那个月（m 从 1 数）；x 是有消息的那些月的平均的几倍
export function peakMonthOf(months) {
  const active = months.map((m, i) => ({ m: i + 1, u: m.u })).filter((m) => m.u > 0);
  if (active.length < 2) return null;
  let best = active[0];
  for (const m of active) if (m.u > best.u) best = m;
  const avg = active.reduce((x, m) => x + m.u, 0) / active.length;
  return { m: best.m, u: best.u, x: best.u / avg };
}

// 多窗并行：每个 10 分钟格子里有几个不同的会话在收你的消息；一天取最多的那一格。
// levels[k] = 一天里至少有一格同时 k 个会话的天数（k = 0…12）；peak 全年最多同时几个，peakDay 是哪天
export function parOf(par) {
  const byDay = {};
  for (const slot in par || {}) {
    const day = slot.slice(0, 10);
    const n = par[slot].length;
    if (!byDay[day] || n > byDay[day]) byDay[day] = n;
  }
  const levels = new Array(13).fill(0);
  let peak = 0;
  let peakDay = '';
  for (const day of Object.keys(byDay).sort()) {
    const n = byDay[day];
    for (let k = 0; k <= Math.min(12, n); k++) levels[k]++;
    if (n > peak) {
      peak = n;
      peakDay = day;
    }
  }
  return { peak, peakDay, levels };
}

// 法定节假日里来过几天（n），以及到最后开工那天为止一共放过几天假（of）；这一年没有假日表就是 null（不判节假日劳模）
export function holidayOf(dayKeys, year, region) {
  const set = region ? holidaysOf(year, region) : null;
  if (!set) return null;
  const last = dayKeys[dayKeys.length - 1] || '';
  const hit = dayKeys.filter((k) => set.has(k));
  return { region, n: hit.length, of: [...set].filter((k) => k <= last).length, need: HOLIDAY_NEED[region] };
}

// you：你说的（估算令牌）；it：它回的输出令牌。比例只在两边都有数时才算。
// youTok/itTok 是拿来算比例的那部分（聚合版只用有令牌记录的几家，免得拿全部的话去比一部分的回复）
export function saidOf(you, it, uchars = 0, chars = 0, youTok = you, itTok = it) {
  you = Math.round(you);
  const ratio = youTok >= 20 && itTok > 0 ? itTok / youTok : 0;
  // youTok 也留着：token 总量拆成「你说的 + 它回的 + 上下文和缓存」时，只有它和 you 一样才能这么拆
  return { you, it, uchars, chars, ratio, youTok: Math.round(youTok) };
}

// 聚合版额外要的：各家占比、逐月谁当家、同一天用得最多的那天
export function buildMix(perSource, year) {
  const list = perSource
    .map((s) => ({ id: s.src, name: s.name, u: s.totals.u, a: s.totals.a, days: s.activeDays, sessions: s.totals.sessions, tokens: s.totals.tokens, weight: s.cal.reduce((x, y) => x + y, 0) }))
    .filter((s) => s.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const total = list.reduce((x, s) => x + s.weight, 0) || 1;
  for (const s of list) s.share = s.weight / total;

  const lead = [];
  for (let m = 0; m < 12; m++) {
    let top = null;
    const row = {};
    for (const s of perSource) {
      const sc = s.months[m].score;
      if (sc > 0) row[s.src] = Math.round(sc);
      if (sc > 0 && (!top || sc > top.sc)) top = { id: s.src, name: s.name, sc };
    }
    lead.push({ top: top ? top.id : '', name: top ? top.name : '', row });
  }

  const nDays = daysInYear(year);
  let mixed = null;
  let multiDays = 0;
  for (let i = 0; i < nDays; i++) {
    const used = perSource.filter((s) => s.cal[i] > 0);
    if (used.length >= 2) multiDays++;
    if (used.length >= 2 && (!mixed || used.length > mixed.n || (used.length === mixed.n && used.reduce((x, s) => x + s.cal[i], 0) > mixed.score))) {
      mixed = { key: keyOfIndex(year, i), n: used.length, names: used.map((s) => s.name), score: used.reduce((x, s) => x + s.cal[i], 0) };
    }
  }

  // 每家在你这儿的「角色」：它最突出的时段和最常干的活
  const roles = perSource
    .filter((s) => s.activeDays > 0)
    .map((s) => {
      const acts = s.acts.filter(([k]) => k !== 'other');
      const projs = s.projects.filter((p) => p.name !== '主目录').slice(0, 4);
      return { id: s.src, name: s.name, band: s.color.top.name, bandId: s.color.top.id, act: acts[0] ? acts[0][0] : '', proj: projs[0] ? projs[0].name : '', projs: projs.map((p) => ({ name: p.name, days: p.days })), tool: s.totals.tool, u: s.totals.u, a: s.totals.a, days: s.activeDays, lastDay: s.lastDay };
    });

  return { list, lead, mixed, multiDays, roles };
}
