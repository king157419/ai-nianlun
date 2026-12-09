// 0.1.6 起：让年度报告有起伏的几页。和 cards.js 一样只出数据（卡片），终端、网页、存图各自去画。
// 0.1.7 的页序（终端、网页同一个顺序，见 PAGE_ORDER）：
//   封面 → 猜一猜 → 口头禅 → 各家与模型 → 花费 → 最忙的一天 → 那一夜 → 项目工地 → 命令回放
//   → 你说的和它回的 → 花絮 → 砸得最狠的文件 → 称号揭晓（揭晓完再按一下列出点亮的别的称号）→ 片尾
// 每个数只在一页出现（片尾是回顾，可以重提）；封面不剧透称号和那一夜的时刻。
// 全部来自真实统计：每句话里的数都能在别的页上对上（tools/audit-numbers.mjs 交叉核对）。
// priv：用户自己的内容（项目名、原话）。存图、分享默认不带；口头禅那一个词除外。

import { balanceOK, catchCount, catchphrase, sameKind, hoursNum, nearOf, overOf, overX, pickTitles, sameMeaning, TITLES, traits } from './cards.js';
import { clockWord, hourText, mdOf, num, pct, prettyModel } from './fmt.js';
import { getLang, tr } from './i18n.js';
import { h53 } from './util.js';
import { isContPhrase, normPhrase, textLength } from './text.js';

const clean = (s) => String(s || '').replace(/[{}]/g, '').trim();
const H = 3600000;

// ---------- 猜一猜：你今年跟 AI 最常说的是哪句（口头禅第一名） ----------
// 正确答案就是口头禅；另两个从和它同一种的里挑紧跟着的（0.1.10 起是口头禅列表的第二、三名；旧数据里答案是整句短话就只挑整句短话，
// 是常用词就只挑常用词），不够就用常见词。说法带上天数（days），翻牌、存图写的数和口头禅页同一个写法（cards.js 的 catchCount）。
// 顺序打乱，但同一份数据永远是同一个顺序（按答案和选项算一个固定的种子）。
// 消息不到 30 条、或者没有一个说过 5 次以上的词，就不出这一题。
export function guessOf(S) {
  const cp = catchphrase(S);
  if (!S.totals || S.totals.u < 30 || !cp || cp.n < 5) return null;
  const ans = clean(cp.text);
  const low = (s) => s.toLowerCase();
  const taken = [ans];
  const ok = (s) => s && [...s].length <= 12 && !taken.some((x) => low(x) === low(s) || low(x).includes(low(s)) || low(s).includes(low(x)));
  const picks = [];
  // 只从和答案同一种的里挑（答案是整句短话就挑整句短话），次数都不比答案多
  for (const [s, n, d] of sameKind(S, cp)) {
    const t = clean(s);
    if (picks.length >= 2) break;
    if (n < 2 || !ok(t)) continue;
    picks.push(d != null ? { text: t, n, days: d } : { text: t, n });
    taken.push(t);
  }
  for (const t of tr('gs.fill')) {
    if (picks.length >= 2) break;
    if (ok(t)) {
      picks.push({ text: t, n: 0 });
      taken.push(t);
    }
  }
  const opts = [{ text: ans, n: cp.n, ...(cp.days != null ? { days: cp.days } : {}), ok: true }, ...picks.map((p) => ({ ...p, ok: false }))];
  // 固定的洗牌：种子来自选项本身
  let seed = h53(opts.map((o) => o.text + ':' + o.n).join('|')) % 2147483647 || 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = opts.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [opts[i], opts[j]] = [opts[j], opts[i]];
  }
  const g = { text: ans, n: cp.n, options: opts.map((o) => (o.days != null ? { text: o.text, n: o.n, days: o.days } : { text: o.text, n: o.n })), correct: opts.findIndex((o) => o.ok) };
  if (cp.days != null) g.days = cp.days;
  return g;
}

export function guessCard(S) {
  const g = guessOf(S);
  if (!g) return null;
  return { id: 'guess', kicker: tr('k.guess'), big: tr('gs.big'), kind: 'name', line: tr('gs.q'), guess: g, viz: [] };
}

// ---------- 开场一句定调的话（网页封面）：不剧透——不写称号、不写那一夜的时刻、不写口头禅（猜一猜的答案） ----------
// 写一共花了多少小时（约等于几个工作日）；时长不到一个工作日就写今年第一次找它是哪天
export function openingLine(S) {
  const T = S.totals;
  const h = (T.activeMs || 0) / 3600000;
  if (h >= 8) return tr('op.hours', hoursNum(T.activeMs), Math.round(h / 8));
  if (S.firstDay) return tr('op.first', mdOf(S.firstDay));
  return tr('op.days', S.activeDays, Math.max(S.activeDays, S.cal.length));
}

// ---------- 口头禅：整页一个大字，下面写「N 天里说过，一共 M 次」；第二、三名小字 ----------
// 第二、三名和第一名同一种、同一个口径（说法写天数和次数，天数不比第一名多；旧数据的整句短话 / 常用词不混排，次数不比第一名多）
export function catchCard(S) {
  const cp = catchphrase(S);
  if (!cp || cp.n < 5) return null;
  const top = clean(cp.text);
  const say = cp.kind === 'say';
  const rest = sameKind(S, cp)
    .map(([s, n, d]) => [clean(s), n, d])
    .filter(([s, n, d]) => s && n >= 3 && (!say || d >= 2) && s.toLowerCase() !== top.toLowerCase())
    .filter((r, i, a) => a.findIndex((x) => x[0].toLowerCase() === r[0].toLowerCase()) === i)
    .sort((a, b) => (say ? b[2] - a[2] : 0) || b[1] - a[1])
    .slice(0, 2);
  // v：这一行后面写的数（说法「12 天 · 30 次」，旧的「×30」）
  const row = ([s, n, d], i) => ({ label: tr(i ? 'ct.third' : 'ct.second'), text: s, n: num(n), ...(say ? { days: num(d), v: tr('ct.rowD', num(d), num(n)) } : { v: '×' + num(n) }) });
  const card = {
    id: 'catch',
    kicker: tr('k.catch'),
    big: top,
    kind: 'name',
    line: catchCount(cp),
    n: cp.n,
    viz: rest.length ? [{ type: 'runners', priv: true, rows: rest.map(row) }] : [],
  };
  if (say) card.days = cp.days;
  return card;
}

// ---------- 那一夜回放：最晚收工那一晚，你几点说完最后一句、它又自己干到几点、中间动手几次 ----------
// 同一口径：最晚收工（一晚算到早上 6 点）；没有夜里的记录、或者那一晚你走了不到一刻钟又没怎么动手，就不出这一页
export function nightCard(S) {
  const N = S.lastNight;
  if (!N) return null;
  const gap = N.t - N.lu;
  if (gap < 15 * 60000 && N.tools < 5) return null;
  // 最晚收工就是大字那个时刻，下面不再重复写一行
  const facts = [[tr('nt.alone'), hoursText(gap)]];
  if (N.tools) facts.push([tr('nt.acts'), tr('nt.actsV', num(N.tools), num(N.n.read), num(N.n.edit), num(N.n.run))]);
  // 尺子从你开口前一个钟头画到它收工后一个钟头：中午以前的钟点算成 24 点以后（凌晨 1 点 = 25），一晚画成一条直线
  const x = (h, mi) => h + mi / 60 + (h < 12 ? 24 : 0);
  const end = x(N.h, N.min);
  let lu = x(N.luh, N.lumin);
  if (lu > end) lu -= 24;
  const big = clockWord(N.h, N.min);
  const digits = (getLang() === 'en' ? N.h % 12 || 12 : N.h) + ':' + String(N.min).padStart(2, '0');
  return {
    id: 'night',
    kicker: tr('nt.kick', mdOf(N.key)),
    big,
    digits, // 终端大号数字只画得了 5:51，「凌晨」「AM」跟在后面
    dunit: big.replace(digits, '').trim(),
    kind: 'num',
    line: tr('nt.line', clockWord(N.luh, N.lumin)),
    viz: [{ type: 'night', from: Math.max(0, Math.floor(lu) - 1), to: Math.ceil(end) + 1, lu, end, luText: clockWord(N.luh, N.lumin), endText: clockWord(N.h, N.min), n: N.n, tools: N.tools }, { type: 'facts', rows: facts }],
  };
}

// 4 小时 27 分 / 4 hr 27 min（一小时以内写分钟）
export function hoursText(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return tr('u.min', m);
  return tr('u.hm', Math.floor(m / 60), m % 60);
}

// ---------- 花絮：一行一条冷知识，每条一个数，全部来自真实统计；没有的就不写，最多 6 条 ----------
// 原来单独成页的「连续 N 天」（纪录）和「下午 X 点最忙」（活跃高峰）也并在这里
export const TRIVIA_MAX = 6;
export function triviaRows(S) {
  const k = S.cmdKind || {};
  const m = S.mood || {};
  const acts = Object.fromEntries(S.acts || []);
  const out = [];
  const add = (ok, key, ...a) => ok && out.push({ key, text: tr('tv.' + key, ...a) });
  const st = S.streak || {};
  add(st.len >= 2 && st.from, 'streak', num(st.len), st.from ? mdOf(st.from) : '', st.to ? mdOf(st.to) : '');
  add((S.hours || []).some((x) => x > 0), 'peak', hourText(S.peakHour));
  // 有 N 次你只回了一句「继续」：整句短话里最多的那句（6 个字 / 4 个词以内，像一句回话），和口头禅第一名一样就换下一句。
  // 「继续」这类催它接着干的话，次数用片尾、称号里「继续」的那个数（mood.cont），几页写的是同一个数
  const one = oneLineOf(S);
  if (one) out.push({ key: 'oneLine', text: tr('tv.oneLine', num(one.n), one.text), priv: true });
  add(S.nightDays >= 2, 'night', num(S.nightDays));
  // 一天改的次数和「砸得最狠的文件」那页的大数一样时（改动全在同一天）不写，免得同一个数出现两次
  const topN = ((S.topFiles || [])[0] || {}).n;
  add(S.fileDay && S.fileDay.n >= 5 && S.fileDay.n !== topN, 'fileDay', num((S.fileDay || {}).n));
  add(S.weekendDays >= 2, 'weekend', num(S.weekendDays));
  add(S.spawn >= 3, 'spawn', num(S.spawn));
  add(k.rm >= 3, 'rm', num(k.rm));
  add(k.pkg >= 3, 'pkg', num(k.pkg));
  add((acts.web || 0) >= 5, 'web', num(acts.web || 0));
  add((m.why || 0) >= 5, 'why', num(m.why || 0));
  add(S.par && S.par.peak >= 2, 'par', num((S.par || {}).peak));
  add((m.sorry || 0) >= 3, 'sorry', num(m.sorry || 0));
  add(S.comeback && S.comeback.gap >= 7, 'gap', num((S.comeback || {}).gap));
  return out.slice(0, TRIVIA_MAX);
}

export function oneLineOf(S) {
  const cp = catchphrase(S);
  const top = cp ? clean(cp.text).toLowerCase() : '';
  const m = S.mood || {};
  for (const [s, n0] of S.phrases || []) {
    const t = clean(s);
    if (!t || textLength(t) > (/[一-鿿]/.test(t) ? 6 : 4) || t.toLowerCase() === top) continue;
    const cont = isContPhrase(t);
    // 「继续吧」「接着来」这类变体都算在「继续」的数里，单独不写
    if (cont && !/^(继续|continue)$/i.test(normPhrase(t))) continue;
    const n = cont ? m.cont || n0 : n0;
    if (n < 5) continue;
    return { text: t, n };
  }
  return null;
}

export function triviaCard(S) {
  const rows = triviaRows(S);
  if (rows.length < 3) return null;
  // priv：写着你原话的那几行（第几行），存图、分享不带
  const priv = rows.map((r, i) => (r.priv ? i : -1)).filter((i) => i >= 0);
  return { id: 'trivia', kicker: tr('k.trivia'), big: tr('tv.big'), kind: 'name', line: '', viz: [{ type: 'trivia', rows: rows.map((r) => r.text), ...(priv.length ? { priv } : {}) }] };
}

// ---------- 全部称号（数据层）：点亮的带强弱（x，排序用），没亮的带进度（还差多少）----------
// 界面上只用点亮的那几个的名字、判词、证据（称号揭晓页「你还点亮了这几个」、换称号）；
// 0.1.9 起强弱和进度都只留在数据层，不出现在任何界面上（用户：知道了门槛就没意思了）
export function titleBook(S, mix = null, elapsed = 0) {
  const t = traits(S, elapsed);
  const rows = TITLES.map((x) => {
    const lit = !!x.need(t);
    const p = lit ? null : x.progress(t);
    return { id: x.id, lit, s: lit ? x.score(t) : 0, proof: lit ? x.proof(t) : '', p, near: lit ? 1 : nearOf(p) };
  });
  // 端水大师（多家 AI 才有）
  const bal = balanceOK(mix);
  let bp = null;
  if (!bal) bp = !mix || mix.list.length < 3 ? { cur: mix ? mix.list.length : 1, need: 3, k: 't', key: 'balanceOne', args: [] } : { cur: 0.5, need: mix.list[0].share, k: 't', key: 'balanceTop', args: [pct(mix.list[0].share)] };
  rows.push({ id: 'balance', lit: bal, s: bal ? 1.3 : 0, proof: bal ? tr('p.balance', mix.list.length, pct(mix.list[0].share)) : '', p: bp, near: bal ? 1 : nearOf(bp) });
  rows.sort((a, b) => b.lit - a.lit || b.s - a.s || b.near - a.near);
  return rows.map((r) => {
    const name = tr('t.' + r.id);
    const quip = tr('q.' + r.id);
    // 点亮的：x 是强弱（排序用，不显示）；没点亮的：p 是进度（不显示）
    const o = r.lit ? overOf(r.id, t, mix) : null;
    return { id: r.id, name, quip, lit: r.lit, s: r.s, proof: r.lit && !sameMeaning(quip, r.proof) ? r.proof : '', x: overX(o), p: r.lit ? null : r.p };
  });
}

// ---------- 片尾字幕 ----------
export function creditsCard(S, { mix = null } = {}) {
  const T = S.totals;
  const models = (S.models || []).filter((m) => m.a > 0).map((m) => prettyModel(m.name));
  const roles = [];
  if (models[0]) roles.push({ role: tr('cr.star'), names: [models[0]] });
  const guests = [...(mix && mix.list.length >= 2 ? mix.list.slice(0, 4).map((s) => s.name) : []), ...models.slice(1, 4)].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 5);
  if (guests.length) roles.push({ role: tr('cr.guest'), names: guests });
  const projs = (S.projects || []).filter((p) => p.name !== '主目录').slice(0, 3).map((p) => clean(p.name));
  if (projs.length) roles.push({ role: tr('cr.place'), names: projs, priv: true });
  const cmds = (S.cmds || []).slice(0, 3).map(([c, n]) => c + ' ×' + num(n));
  if (cmds.length) roles.push({ role: tr('cr.script'), names: cmds });
  const m = S.mood || {};
  const thanks = [...(m.cont ? [tr('cr.cont', num(m.cont))] : []), ...(m.thanks ? [tr('cr.thx', num(m.thanks))] : [])];
  if (thanks.length) roles.push({ role: tr('cr.thanks'), names: thanks });
  if (roles.length < 2) return null;
  const egg = T.tokens ? tr('cr.eggT', num(T.sessions), hoursNum(T.activeMs), num(T.tokens), S.year + 1) : tr('cr.egg', num(T.sessions), hoursNum(T.activeMs), S.year + 1);
  return { id: 'credits', kicker: tr('k.credits'), big: tr('cr.big', S.year), kind: 'name', line: tr('cr.line'), viz: [{ type: 'credits', rows: roles, egg }] };
}

// ---------- 把这几页插进一本的卡片里，按 PAGE_ORDER 排好；另给开场那句话和猜一猜 ----------
// 猜一猜不在 cards 里（book.guess），终端、网页都把它放在封面后面
export const PAGE_ORDER = ['cover', 'catch', 'rank', 'cost', 'heat', 'night', 'projects', 'commands', 'versus', 'trivia', 'file', 'title', 'credits'];
// built：buildCards 的结果（就地改它的 cards，返回 { guess, opening }）
export function addStory(S, built, { mix = null, elapsed = 0 } = {}) {
  const cards = built.cards;
  const thin = S.activeDays < 3 || S.totals.u + S.totals.a < 10;
  const opening = openingLine(S);
  const title = cards.find((c) => c.id === 'title');
  if (title) {
    title.lead = tr('tt.lead');
    // 能换成哪些称号：全部点亮了的（揭晓页里点一个就换，分享图跟着换）
    const book = titleBook(S, mix, elapsed);
    // 按强弱从强到弱排（只排顺序，不写依据）
    title.choices = book.filter((r) => r.lit).sort((a, b) => b.x - a.x).map((r) => ({ id: r.id, name: r.name, quip: r.quip, proof: r.proof }));
  }
  if (thin) return { guess: null, opening };
  cards.push(...[catchCard(S), nightCard(S), triviaCard(S), creditsCard(S, { mix })].filter(Boolean));
  const rank = (c) => {
    const i = PAGE_ORDER.indexOf(c.id);
    return i < 0 ? PAGE_ORDER.indexOf('title') - 0.5 : i;
  };
  cards.sort((a, b) => rank(a) - rank(b));
  return { guess: guessCard(S), opening };
}

export { otherTitles } from './reveal.js';
export { pickTitles };
