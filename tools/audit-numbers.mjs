// 数字自查：同一份报告在终端成绩单、每一页卡片、成绩单摘要、文字版、两种分享图、网页面板里写到的数，
// 收集起来逐项交叉核对——同一个量（消息、会话、开工天数、连续、最忙那天、最晚收工、金额、token、你说/它回、
// 主力占比、称号依据……）在哪儿都必须是同一个数、同一种写法。
//
// 用法：node tools/audit-numbers.mjs [--lang zh|en] [--real] [网页文字.txt ...]
//   不带参数：中英文两遍都查演示数据，有出入就列出来，退出码 1。
//   --real：查本机的真实数据（和直接运行 nianlun 读的是同一份）。输出里会带项目名之类的私人内容，别存进仓库。
//   带上从浏览器里抄下来的网页文字（get_page_text 的结果存成文件），一起按同样的规矩查。
// 测试（test/audit.test.mjs）直接调 auditReport，出入为空才算过。
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { clockWord, mdOf, money, num, numRest, pct, prettyModel, ratioText, timesText } from '../src/core/fmt.js';
import { getLang, setLang, tr, useLang } from '../src/core/i18n.js';
import { panelData, peakLines, saidParts, scoreGrid, styledShareSVG, tokenSplit } from '../src/core/panel.js';
import { shareText } from '../src/core/share.js';
import { minimalRows } from '../src/cli/styles.js';
import { renderCard } from '../src/cli/render.js';
import { catchCount, catchphrase, dayBusy, GAP_MIN_SLOTS, hoursNum } from '../src/core/cards.js';
import { pageSVG } from '../src/core/page.js';
import { oneLineOf } from '../src/core/story.js';
import { isContPhrase } from '../src/core/text.js';
import { SLOT_MIN } from '../src/core/shard.js';
import { lostDay } from '../src/core/stats.js';

const RUN_GAP = 5 * 60000; // 和 shard.js 的 GAP 一样：隔不到 5 分钟的两次动静连成一段
import { dayIndex, makeClock } from '../src/core/time.js';
import { heatLevels, heatOf } from '../src/core/color.js';

const plain = (rows) => rows.map((r) => r.segs.map((s) => (s.alt != null ? s.alt : s.t)).join('')).join('\n');
// SVG 里的字：每个 <text> 一行，去掉标签、还原转义
const svgText = (svg) =>
  (svg.match(/<text[^>]*>[\s\S]*?<\/text>/g) || [])
    .map((t) => t.replace(/<[^>]+>/g, ''))
    .map((t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
    .join('\n');

// 一本里所有出现数字的地方，按「哪儿 → 纯文字」收好
export function textsOf(report, book) {
  const out = {};
  out['终端成绩单'] = plain(minimalRows(report, book, { fine: false, color: false }));
  for (const c of book.cards) out['卡片:' + c.id] = plain(renderCard(c, book, report, { iw: 62, fine: false, color: false }));
  // 称号揭晓完再按一下：你还点亮了这几个（只列名字）
  const tc = book.cards.find((c) => c.id === 'title');
  if (tc) out['卡片:title+点亮'] = plain(renderCard(tc, book, report, { iw: 62, fine: false, color: false, more: true }));
  out['成绩单摘要'] = book.summary.rows.map((r) => r.k + ' ' + r.v).join('\n');
  // 存图：口头禅页、猜一猜（图上写答案和「N 天里说过，一共 M 次」）
  const cc = book.cards.find((c) => c.id === 'catch');
  if (cc) out['存图:catch'] = svgText(pageSVG(report, book, cc));
  if (book.guess) out['存图:guess'] = svgText(pageSVG(report, book, book.guess));
  out['文字版'] = shareText(report, book, { full: true });
  out['分享图:简约'] = svgText(styledShareSVG(report, book, { style: 'minimal' }));
  out['分享图:详细'] = svgText(styledShareSVG(report, book, { style: 'detailed' }));
  const P = panelData(report, book);
  // 开场那句话（网页封面）：全年一共多少小时、约等于几个工作日
  out['开场白'] = String(book.opening || '').replace(/[{}]/g, '');
  out['网页面板'] = [...scoreGrid(P).map((c) => c[0] + ' ' + c[1]), ...saidParts(P).map((p) => p.k + ' ' + p.v), P.tokSplit ? P.tokSplit.line : '', ...peakLines(P)].join('\n');
  return out;
}

// 每个量的标准写法（按当前语言）
export function canon(report, book) {
  const S = book.stats;
  const T = S.totals;
  const P = panelData(report, book);
  const top = book.id === 'all' && book.mix && book.mix.list.length >= 2 ? book.mix.list[0] : null;
  const model0 = S.models.find((m) => m.a > 0);
  const sp = tokenSplit(S);
  const file = (S.topFiles || [])[0];
  const pw = S.peakWeek && S.peakWeek.u >= 20 && S.peakMonth ? S.peakWeek : null;
  const pm = pw ? S.peakMonth : null;
  const hrs = (T.activeMs || 0) / 3600000;
  // token 总量拆成输入 + 缓存 + 输出的那种写法（你说的 token 估不全时）
  const io = sp && !sp.ctx;
  return {
    msgs: num(T.u),
    busiestU: S.busiest ? num(S.busiest.u) : null,
    sessions: num(T.sessions),
    busiestSes: S.busiest && S.busiest.nSes != null ? String(S.busiest.nSes) : null,
    days: String(S.activeDays),
    passed: String(P.passed),
    streak: String(S.streak.len),
    late: S.late && S.late.key ? clockWord(S.late.h, S.late.min) : null,
    lateDay: S.late && S.late.key ? mdOf(S.late.key) : null,
    tokens: T.tokens ? num(T.tokens) : null,
    ctx: sp && sp.ctx ? sp.ctx : null,
    you: S.said && S.said.you >= 20 ? num(S.said.you) : null,
    it: S.said && S.said.it ? num(S.said.it) : null,
    ratio: S.said && S.said.ratio ? ratioText(S.said.ratio).replace('1 : ', '') : null,
    cost: S.cost && S.cost.priced && S.cost.cny >= 1 ? money(S.cost.cny) : null,
    busiestDay: S.busiest ? mdOf(S.busiest.key) : null,
    mainName: top ? top.name : model0 ? prettyModel(model0.name) : null,
    mainShare: top ? pct(top.share) : model0 ? pct(model0.share) : null,
    fileN: file ? num(file.n) : null,
    title: book.title ? book.title.name : null,
    // 最拼的一周、最拼的一个月（卡片 weeks、简约那一行）
    weekNo: pw ? String(pw.no) : null,
    weekU: pw ? num(pw.u) : null,
    weekX: pw ? timesText(pw.x) : null,
    weekAvg: pw ? num(Math.round(pw.avg)) : null,
    monthU: pm ? num(pm.u) : null,
    // 全年一共忙了多久：成绩单「会话」那一行、片尾彩蛋、开场白（满 8 小时才写小时数）都是这一个数
    hours: hoursNum(T.activeMs || 0),
    hoursOpen: hrs >= 8 ? hoursNum(T.activeMs) : null,
    workdays: hrs >= 8 ? String(Math.round(hrs / 8)) : null,
    tokIn: io ? num(T.in) : null,
    tokCache: io ? numRest(T.tokens, [T.in, T.out]) : null,
    tokOut: io ? num(T.out) : null,
  };
}

// 规矩：某种写法后面（或前面）跟的数，只许是这几个值之一。
// re 的第一个非空捕获组是数；allow 是允许的值（canon 里的键）。
// 分享图里数在上、名目在下（「286」换行「开工的天数」），所以每条都有「名目在前」和「数在前换行名目」两种写法。
// 空白一律写 [ \t]，不跨行，免得把上一行的名目和下一行的数凑成一对。
const N = '([\\d,]+)(?![\\d.,])'; // 整数（后面不能紧跟小数点，免得把 5.6 小时当成 5）
const TIME_ZH = '((?:凌晨|早上|上午|中午|下午|晚上|深夜) \\d+:\\d\\d)';
const r = (s) => new RegExp(s, 'gm');
const RULES = {
  zh: [
    ['消息条数', r(`${N}[ \\t]?条|^${N}\\n条消息|(?<!一条)消息[ \\t]+${N}`), ['msgs', 'busiestU', 'weekU', 'weekAvg', 'monthU']],
    ['第几周', r(`第 ${N} 周`), ['weekNo']],
    ['平常一周的几倍', r(`平常一周的 \\{?([\\d.]+)\\}? 倍`), ['weekX']],
    ['会话个数', r(`(?<!最长的|那个)会话[ \\t]+${N}|${N}[ \\t]?个会话|^${N}\\n个会话`), ['sessions', 'busiestSes']],
    ['开工天数', r(`开工(?:天数)?[ \\t]+${N}|^${N}\\n开工的天数|${N}[ \\t]?\\/[ \\t]?[\\d,]+[ \\t]?天|^[ \\t]*${N}[ \\t]+天$`), ['days', 'streak']],
    ['今年过去', r(`今年过去 ${N} 天|[\\d,]+[ \\t]?\\/[ \\t]?${N}[ \\t]?天`), ['passed']],
    ['最长连续', r(`(?:最长)?连续[ \\t]+${N}|^${N}\\n最长连续`), ['streak']],
    ['最晚收工钟点', r(`最晚收工[ \\t：:]*${TIME_ZH}|^${TIME_ZH}\\n最晚收工`), ['late']],
    ['最晚收工日期', r(`最晚收工[ \\t：:]*(?:凌晨|早上|上午|中午|下午|晚上|深夜) \\d+:\\d\\d[ \\t·（(]*(\\d+\\/\\d+)`), ['lateDay']],
    ['亿级 token', r(`([\\d.]+ 亿)`), ['tokens', 'ctx', 'you', 'it', 'tokIn', 'tokCache', 'tokOut']],
    ['输入 token', r(`= 输入 ([\\d.,]+(?: 万| 亿)?)`), ['tokIn']],
    ['缓存 token', r(`\\+ 缓存 ([\\d.,]+(?: 万| 亿)?)`), ['tokCache']],
    ['输出 token', r(`\\+ 输出 ([\\d.,]+(?: 万| 亿)?)`), ['tokOut']],
    ['全年小时', r(`加起来 ([\\d.,<]+) 小时|片长 ([\\d.,<]+) 小时|个 · ([\\d.,<]+) 小时`), ['hours']],
    ['工作日', r(`差不多 (\\d+) 个工作日`), ['workdays']],
    ['token 总量', r(`token 总量[ \\t]+([\\d.,]+(?: 万| 亿)?)|^([\\d.,]+(?: 万| 亿)?)\\ntoken 总量|([\\d.,]+(?: 万| 亿)?) token（含`), ['tokens']],
    ['上下文和缓存', r(`上下文和缓存[ \\t]+([\\d.,]+(?: 万| 亿)?)`), ['ctx']],
    ['你说的', r(`约 ?([\\d.,]+(?: 万| 亿)?) token`), ['you']],
    ['它回的', r(`它回(?:了|的)?[ \\t]+([\\d.,]+(?: 万| 亿)?)(?=[ \\t]*(?:token|·|$))`), ['it']],
    ['你说:它回', r(`你说 ?: ?它回[ \\t]+1 ?: ?([\\d,.]+)|· 1:([\\d,.]+)$|^[ \\t]*1:([\\d,.]+)[ \\t]*$|它回 ([\\d,.]+) 个`), ['ratio']],
    ['折合金额', r(`折合[ \\t]*(¥[\\d,.]+)|^(¥[\\d,.]+)\\n按 API 价折合`), ['cost']],
    ['最忙的一天', r(`最忙(?:的一天)?[ \\t]+(\\d+\\/\\d+)`), ['busiestDay']],
    ['主力占比', r(`主力[：: \\t]+[^\\n]*? (\\d+%)`), ['mainShare']],
    ['文件改动次数', r(`${N} ?次修改|改了 ${N} 次`), ['fileN']],
  ],
  en: [
    ['messages', r(`${N} ?messages?\\b|^${N}\\nmessages|Messages[ \\t]+${N}`), ['msgs', 'busiestU', 'weekU', 'weekAvg', 'monthU']],
    ['week number', r(`Week ${N}`), ['weekNo']],
    ['times a normal week', r(`([\\d.]+)× a normal week`), ['weekX']],
    ['sessions', r(`(?<!Longest )Sessions[ \\t]+${N}|${N} sessions\\b|^${N}\\nsessions`), ['sessions', 'busiestSes']],
    ['active days', r(`Active days[ \\t]+${N}|${N} of [\\d,]+$|${N} active days|^${N}\\ndays together|Active[ \\t]+${N} days|^[ \\t]*${N}[ \\t]+days$`), ['days', 'streak']],
    ['days so far', r(`[\\d,]+ of ${N}$`), ['passed']],
    ['streak', r(`(?:Longest streak|Streak)[ \\t]+${N}|${N}-day streak|^${N}\\ndays in a row`), ['streak']],
    ['latest sign-off time', r(`Latest sign-off[ \\t:]*(\\d+:\\d\\d [AP]M)|^(\\d+:\\d\\d [AP]M)\\nLatest sign-off`), ['late']],
    ['latest sign-off date', r(`Latest sign-off[ \\t:]*\\d+:\\d\\d [AP]M[ \\t·(]*([A-Z][a-z]{2} \\d+)`), ['lateDay']],
    ['total tokens', r(`Total tokens[ \\t]+([\\d.,]+[KMB]?)|([\\d.,]+[KMB]?) tokens (?:incl|with)|^([\\d.,]+[KMB]?)\\ntotal tokens`), ['tokens']],
    ['tokens in', r(`= ([\\d.,]+[KMB]?) in \\+`), ['tokIn']],
    ['tokens cache', r(`\\+ ([\\d.,]+[KMB]?) cache \\+`), ['tokCache']],
    ['tokens out', r(`\\+ ([\\d.,]+[KMB]?) out$`), ['tokOut']],
    ['hours this year', r(`^([\\d.,<]+) hours with AI|([\\d.,<]+) hours of footage|· ([\\d.,<]+) hrs`), ['hours']],
    ['workdays', r(`about (\\d+) full workdays`), ['workdays']],
    ['context & cache', r(`(\\d[\\d.,]*[KMB]?) context & cache|Context & cache[ \\t]+(\\d[\\d.,]*[KMB]?)`), ['ctx']],
    ['you typed', r(`~([\\d.,]+[KMB]?) tokens?`), ['you']],
    ['AI wrote', r(`(?:AI|It) wrote[ \\t]+([\\d.,]+[KMB]?)(?=[ \\t]*(?:tokens?|·|$))`), ['it']],
    ['ratio', r(`You : AI 1 : ([\\d,.]+)|· 1:([\\d,.]+)$|^[ \\t]*1:([\\d,.]+)[ \\t]*$|it wrote ([\\d,.]+)$`), ['ratio']],
    ['API cost', r(`(?:At API prices|API value)[ \\t]+(\\$[\\d,.]+)|(\\$[\\d,.]+) (?:at API prices|API value)|^(\\$[\\d,.]+)\\nat API prices`), ['cost']],
    ['busiest day', r(`Busiest(?: day)?[ \\t]+(?:[A-Z][a-z]{2}, )?([A-Z][a-z]{2} \\d+)`), ['busiestDay']],
    ['main share', r(`(?:Mostly|Main AI)[: \\t]+[^\\n]*? \\(?(\\d+%)`), ['mainShare']],
    ['file edits', r(`${N} edits?\\b`), ['fileN']],
  ],
};

// 必须出现的地方：这几个量在这几处都要写到（写成标准写法）。
// 0.1.7 删并了几页：总览 → 封面，纪录的「连续 N 天」→ 花絮，最晚收工 → 那一夜，最拼的一周 → 最忙的一天，token 总量 → 片尾。
// 前面带 ! 的是这一页一定要在（不在就报出来），免得删了页、核对项跟着悄悄失效。
const MUST = [
  ['msgs', ['终端成绩单', '成绩单摘要', '文字版', '分享图:简约', '分享图:详细', '!卡片:cover']],
  ['sessions', ['终端成绩单', '成绩单摘要', '文字版', '分享图:简约', '分享图:详细', '!卡片:cover']],
  ['days', ['终端成绩单', '成绩单摘要', '文字版', '分享图:简约', '分享图:详细', '!卡片:cover']],
  ['passed', ['!卡片:cover']],
  ['late', ['终端成绩单', '文字版', '分享图:简约', '分享图:详细', '卡片:night']],
  ['streak', ['终端成绩单', '成绩单摘要', '卡片:trivia']],
  ['tokens', ['终端成绩单', '成绩单摘要', '文字版', '分享图:详细', '卡片:credits']],
  ['cost', ['终端成绩单', '成绩单摘要', '文字版', '!卡片:cost']],
  ['mainShare', ['成绩单摘要', '文字版', '分享图:简约', '分享图:详细']],
  ['title', ['终端成绩单', '文字版', '分享图:简约', '分享图:详细', '!卡片:title']],
  ['weekNo', ['!卡片:heat', '网页面板']],
  ['weekU', ['!卡片:heat', '网页面板']],
  ['weekX', ['!卡片:heat', '网页面板']],
  ['monthU', ['网页面板']],
  ['hours', ['成绩单摘要', '卡片:credits']],
  ['hoursOpen', ['开场白']],
];
// 太薄的一本（不到 3 天、或者没几条）只出封面和称号两页，别的页本来就没有
const THIN_PAGES = new Set(['卡片:cover', '卡片:title']);

export function auditTexts(texts, C, lang) {
  const problems = [];
  for (const [name, re, keys] of RULES[lang]) {
    const allow = new Set(keys.flatMap((k) => [].concat(C[k])).filter((v) => v != null));
    for (const [where, text0] of Object.entries(texts)) {
      // 「还差 54 条消息」「−54 messages」「54 more messages」是离某个数还差多少，不是哪个量本身
      const text = text0.replace(/差 [\d.,]+[万亿K]?/g, '差 #').replace(/−[\d.,]+K?|[\d.,]+K? more\b/g, '#');
      for (const m of text.matchAll(re)) {
        const v = m.slice(1).find((x) => x != null);
        if (v == null) continue;
        if (!allow.has(v.trim())) problems.push(`${where} · ${name}：写的是「${v}」，应当是 ${[...allow].map((x) => '「' + x + '」').join(' 或 ') || '（没有这个量）'}　…${m[0]}…`);
      }
    }
  }
  return problems;
}

// 口头禅页、猜一猜、花絮、片尾里和口头禅有关的数：
//   - 口头禅页大字是第一名，下面写的是它的「N 天里说过，一共 M 次」（旧数据写「M 次」），终端、存图同一句；
//   - 第二、三名同一种、同一个口径：说法写「N 天 · M 次」，天数不比第一名多，数和统计里那一条一样；
//   - 猜一猜：答案就是第一名，另两个选项来自口头禅列表紧跟着的几名，翻牌的数（存图上那句）和口头禅页一样；
//   - 花絮「你只回了一句『X』」：X 是整句短话，不是口头禅第一名；数是那句话的次数，「继续」用片尾、称号里「继续」的那个数
export function auditCatch(report, book, texts) {
  const out = [];
  const S = book.stats;
  const cp = catchphrase(S);
  const card = book.cards.find((c) => c.id === 'catch');
  const g = book.guess && book.guess.guess;
  const plainOf = (s) => String(s || '').replace(/[{}]/g, '');
  const top = cp ? plainOf(cp.text).trim() : '';
  if (card) {
    if (!cp) out.push('没有口头禅却出了口头禅页');
    else {
      if (card.big !== top) out.push(`口头禅页大字「${card.big}」不是第一名「${top}」`);
      if (card.line !== catchCount(cp)) out.push(`口头禅页写的是「${plainOf(card.line)}」，应当是「${catchCount(cp, false)}」`);
      for (const w of ['卡片:catch', '存图:catch']) if (texts[w] != null && !texts[w].includes(catchCount(cp, false))) out.push(`${w} 没写「${catchCount(cp, false)}」`);
      const rows = (card.viz.find((v) => v.type === 'runners') || {}).rows || [];
      for (const r of rows) {
        if (cp.kind === 'say') {
          const e = (S.sayings || []).find(([s]) => s === r.text);
          const want = e ? tr('ct.rowD', num(e[1]), num(e[2])) : '';
          if (!e) out.push(`口头禅第二三名「${r.text}」不在口头禅列表里`);
          else if (e[1] > cp.days) out.push(`口头禅第二三名「${r.text}」${e[1]} 天，比第一名 ${cp.days} 天还多`);
          else if (r.v !== want) out.push(`口头禅第二三名「${r.text}」写的是「${r.v}」，应当是「${want}」`);
          else if (texts['卡片:catch'] != null && !texts['卡片:catch'].includes(want)) out.push(`卡片:catch 没写第二三名的「${want}」`);
        } else if (+String(r.n).replace(/,/g, '') > cp.n) out.push(`口头禅第二三名「${r.text}」比第一名还多`);
      }
    }
  }
  if (g) {
    if (!cp || g.text !== top) out.push(`猜一猜的答案「${g.text}」不是口头禅第一名`);
    if (card && (g.n !== card.n || g.days !== card.days)) out.push(`猜一猜的数（${g.days} 天 ${g.n} 次）和口头禅页（${card.days} 天 ${card.n} 次）不一样`);
    if (!g.options[g.correct] || g.options[g.correct].text !== g.text) out.push('猜一猜：标成正确的那个选项不是答案');
    if (cp && cp.kind === 'say') {
      const near = (S.sayings || []).slice(0, 6);
      for (const o of g.options) {
        if (o.n === 0) continue; // 不够两个时补的常见词
        const e = near.find(([s]) => s === o.text);
        if (!e) out.push(`猜一猜的选项「${o.text}」不在口头禅前几名里`);
        else if (e[1] !== o.days || e[2] !== o.n) out.push(`猜一猜的选项「${o.text}」的数和口头禅列表对不上`);
      }
    }
    if (cp && texts['存图:guess'] != null && !texts['存图:guess'].includes(catchCount(cp, false))) out.push(`猜一猜存图没写「${catchCount(cp, false)}」`);
  }
  const one = oneLineOf(S);
  const tv = texts['卡片:trivia'];
  if (one) {
    if (cp && one.text.toLowerCase() === top.toLowerCase()) out.push(`花絮「只回了一句」和口头禅第一名是同一句「${one.text}」`);
    // 花絮最多 6 条，这一条可能被前面的挤掉；页上有这一条，数就得对
    const line = plainOf(tr('tv.oneLine', num(one.n), one.text));
    const head = plainOf(tr('tv.oneLine', '\u0001', one.text)).split('\u0001');
    if (tv != null && tv.includes(head[1]) && !tv.includes(line)) out.push(`花絮里「只回了一句」那条应当是「${line}」`);
    const m = S.mood || {};
    if (isContPhrase(one.text)) {
      if (one.n !== (m.cont || 0)) out.push(`花絮里「${one.text}」写了 ${one.n} 次，片尾和称号里「继续」是 ${m.cont || 0} 次`);
      const cr = texts['卡片:credits'];
      if (cr != null && m.cont && !cr.includes(plainOf(tr('cr.cont', num(m.cont))))) out.push(`片尾没写「${plainOf(tr('cr.cont', num(m.cont)))}」`);
    } else {
      const e = (S.phrases || []).find(([s]) => plainOf(s).trim() === one.text);
      if (!e || e[1] !== one.n) out.push(`花絮里「${one.text}」写了 ${one.n} 次，和整句短话的次数对不上`);
    }
  }
  return out;
}

export function auditReport(report, lang) {
  const before = getLang();
  setLang(lang);
  const problems = [];
  try {
    for (const book of [report.all, ...report.books].filter(Boolean)) {
      const C = canon(report, book);
      const texts = textsOf(report, book);
      const thin = book.stats.activeDays < 3 || book.stats.totals.u + book.stats.totals.a < 10;
      for (const p of auditTexts(texts, C, lang)) problems.push(book.id + ' · ' + p);
      for (const [k, wheres] of MUST) {
        if (C[k] == null) continue;
        for (const w0 of wheres) {
          const w = w0.replace(/^!/, '');
          if (texts[w] == null) {
            if (w0[0] === '!' && (!thin || THIN_PAGES.has(w))) problems.push(`${book.id} · 没有「${w}」这一页，核对不了「${C[k]}」（${k}）`);
          } else if (!texts[w].includes(C[k])) problems.push(`${book.id} · ${w} 里没写「${C[k]}」（${k}）`);
        }
      }
      for (const p of auditCatch(report, book, texts)) problems.push(book.id + ' · ' + p);
      // 不剧透：封面不写称号、不写最晚收工的时刻
      const cover = texts['卡片:cover'] || '';
      if (C.title && cover.includes(C.title)) problems.push(`${book.id} · 封面写了称号「${C.title}」`);
      if (C.late && cover.includes(C.late)) problems.push(`${book.id} · 封面写了最晚收工「${C.late}」`);
      // 那一夜回放和「最晚收工」「睡前派单王」同一口径：同一个时刻、你最后一句在它之前、动手次数加得起来
      const S = book.stats;
      const N = S.lastNight;
      const nc = book.cards.find((c) => c.id === 'night');
      if (N) {
        if (!S.late || N.t !== S.late.t) problems.push(`${book.id} · 那一夜和最晚收工不是同一个时刻`);
        if (!(N.lu > 0 && N.lu <= N.t)) problems.push(`${book.id} · 那一夜：你的最后一句不在收工之前`);
        if (N.n.read + N.n.edit + N.n.run + N.n.other !== N.tools) problems.push(`${book.id} · 那一夜：读、改、跑命令加起来不等于动手次数`);
        if (N.ovn && !(S.overnight >= 1)) problems.push(`${book.id} · 那一夜算睡前派单，可睡前派单是 0 晚`);
        if (nc && C.late && !nc.big.includes(C.late)) problems.push(`${book.id} · 那一夜写的是「${nc.big}」，最晚收工是「${C.late}」`);
      } else if (nc) problems.push(`${book.id} · 没有夜里的记录，却出了那一夜`);
      // 最忙那天一共忙了多久（所有会话、所有工具里隔不到 5 分钟的动静连成段，按 1 分钟一格取并集）和中间最长歇了多久：
      //   忙碌时长 ≤ 24 小时、不超过开工到收工（头上可能多出前一晚连过零点的几分钟）、不短于起止都在这一天的任何一个会话的干活时长
      //   （每段最多差 1 格，stats.js 已经扣掉）、等于那天的格子数；
      //   空档 ≥ 1 小时才写「中间最长歇了」，写的就是格子边的钟点，歇的加忙的不超过 24 小时；没有空档就写第一条、最后一条动静的钟点；
      //   不再写「那天最长的会话」，也不再写「前一晚连着干过来 / 一直干过了零点」这种看不出几点的话
      const B = S.busiest;
      const heat = texts['卡片:heat'] || '';
      if (B && report.zone && texts['卡片:heat'] != null) {
        const clk = makeClock(report.zone);
        const d = dayBusy(B, clk);
        const slot = SLOT_MIN * 60000;
        if (/最长那个会话|前后多久|Longest session|Start to end/.test(heat)) problems.push(`${book.id} · 最忙的一天还在写「那天最长的会话」`);
        if (/前一晚连着干过来|一直干过了零点|from the night before|past midnight/.test(heat)) problems.push(`${book.id} · 最忙的一天还在写「前一晚连着干过来 / 一直干过了零点」`);
        if (clk.parts(B.t0).key !== B.key || clk.parts(B.t1).key !== B.key) problems.push(`${book.id} · 最忙那天的开工、收工不在这一天里`);
        // 这天主要是从输入历史找回来的（一半以上的消息，只剩你说的话、没有回复）：不写一共忙了、中间最长歇了、开工到收工，只写那一句说明；
        //   这时不核对时长（那几行本来就不显示）。反过来，不是找回来的日子不该出这句
        if ((B.hu || 0) > B.u) problems.push(`${book.id} · 最忙那天找回来的消息比那天发的还多`);
        if (lostDay(B) !== !!B.lost) problems.push(`${book.id} · 最忙那天算不算找回记录，和那天的消息来源对不上`);
        if (B.lost) {
          if (!heat.includes(tr('f.lostV'))) problems.push(`${book.id} · 最忙那天是找回来的记录，却没写那句说明`);
          for (const k of ['f.busyHrs', 'f.gap', 'f.busyFrom']) if (heat.includes(tr(k))) problems.push(`${book.id} · 最忙那天是找回来的记录，却还写了「${tr(k)}」`);
        } else if (heat.includes(tr('f.lostV'))) problems.push(`${book.id} · 最忙那天不是找回来的记录，却写了详细记录已清`);
        if (B.lost) {
          // 不显示的时长不核对
        } else if (d && d.gap) {
          if (!heat.includes(tr('f.gapV', d.gap.hrs, d.gap.from, d.gap.to))) problems.push(`${book.id} · 最忙的一天没写中间最长歇了「${d.gap.hrs}（${d.gap.from} → ${d.gap.to}）」`);
          if (heat.includes(tr('f.busyFrom'))) problems.push(`${book.id} · 有像样的空档，却还写了开工到收工`);
          if (d.gap.ms < GAP_MIN_SLOTS * slot) problems.push(`${book.id} · 中间最长歇了不到 1 小时却写了出来`);
          if (d.gap.ms > B.t1 - B.t0 + slot) problems.push(`${book.id} · 中间歇的比开工到收工还长`);
          if (B.busy != null && B.busy + d.gap.ms > 24 * 3600000) problems.push(`${book.id} · 那天忙的加歇的超过 24 小时`);
        } else if (d) {
          if (!heat.includes(tr('f.busyFromV', d.from, d.to))) problems.push(`${book.id} · 最忙的一天没写开工到收工「${d.from} → ${d.to}」`);
          if (heat.includes(tr('f.gap'))) problems.push(`${book.id} · 没有像样的空档，却写了中间最长歇了`);
        }
        if (B.lost) {
          // 同上：找回记录那天不写一共忙了，不核对
        } else if (B.busy == null) {
          if (heat.includes(tr('f.busyHrs'))) problems.push(`${book.id} · 不知道那天忙了几格，却写了一共忙了多久`);
        } else {
          if (!(B.busy >= slot)) problems.push(`${book.id} · 最忙那天忙碌时长不到一格`);
          if (B.busy > 24 * 3600000) problems.push(`${book.id} · 最忙那天忙碌时长超过 24 小时`);
          if (B.busy > B.t1 - B.t0 + RUN_GAP + 2 * slot) problems.push(`${book.id} · 最忙那天忙碌时长比开工到收工还长`);
          if (B.soloMax > B.busy) problems.push(`${book.id} · 最忙那天忙碌时长比当天一个会话的干活时长还短`);
          if (!heat.includes(tr('f.busyHrsV', d.hrs))) problems.push(`${book.id} · 最忙的一天没写一共忙了「${d.hrs}」`);
          if (S.calBusy && S.calBusy[dayIndex(B.key)] * 60000 !== B.busy) problems.push(`${book.id} · 最忙那天的忙碌时长和那天的格子数对不上`);
        }
      }
      // 全年一共忙了多久：和「最忙的一天」同一个口径——每天的忙碌格子加起来（几个窗口、几家、几台电脑同时开着只算一次）。
      //   = 各天之和、≤ 开工天数 × 24 小时、每天 ≤ 24 小时、开工的每一天都有格子；聚合版不多于各家相加、不少于任何一家。
      //   和各会话时长同一个口径再取并集，所以不多于所有会话的干活时长相加 + 小余量（每断开一段 1 分钟、每天 1 分钟，见 stats.js 的 busyCap）
      //   不知道格子的（旧版导出并进来的）退回各会话时长相加，这时候不查这几条
      const T = S.totals;
      // 最忙的一天按「你发的消息」挑：有你的消息记录，那天你发的条数 = 全年各天里最大的（子代理的回复和动手不参与挑选），
      //   卡片上写的「这一天你发了 X 条消息」就是这个数，热力图上那天也是最深的一档；整本没有你的消息记录，才退回按动静挑（那天动静最大）
      if (B) {
        const lv = heatLevels(heatOf(S));
        const i = dayIndex(B.key);
        if (T.u > 0) {
          const mx = Math.max(...S.calU);
          if (B.u !== mx) problems.push(`${book.id} · 最忙那天你发了 ${B.u} 条，可全年有一天发了 ${mx} 条`);
          if (texts['卡片:heat'] != null && !heat.includes(tr('heat.lineU', num(B.u)).replace(/[{}]/g, ''))) problems.push(`${book.id} · 最忙的一天没写「你发了 ${num(B.u)} 条消息」`);
        } else if (S.cal[i] !== Math.max(...S.cal)) problems.push(`${book.id} · 没有你的消息记录，最忙那天却不是动静最大的那天`);
        if (lv[i] !== Math.max(...lv)) problems.push(`${book.id} · 热力图上最忙那天不是最深的一档`);
      }
      if (S.calBusy) {
        const sum = S.calBusy.reduce((x, y) => x + y, 0) * 60000;
        if (sum !== T.activeMs) problems.push(`${book.id} · 全年时长 ${hoursNum(T.activeMs)} 小时不等于各天忙碌时长之和 ${hoursNum(sum)} 小时`);
        if (T.activeMs > S.activeDays * 24 * 3600000) problems.push(`${book.id} · 全年时长超过开工天数 × 24 小时`);
        if (S.calBusy.some((m) => m > 1440)) problems.push(`${book.id} · 有一天忙碌时长超过 24 小时`);
        if (S.busyCap != null && T.activeMs > S.busyCap) problems.push(`${book.id} · 全年时长 ${hoursNum(T.activeMs)} 小时比各会话干活时长相加（加余量）${hoursNum(S.busyCap)} 小时还多`);
        const nz = S.calBusy.filter((m) => m > 0).length;
        if (nz !== S.activeDays) problems.push(`${book.id} · 有忙碌格子的天数 ${nz} 不等于开工天数 ${S.activeDays}`);
      } else if (T.activeMs !== T.sesMs) problems.push(`${book.id} · 不知道格子，全年时长却不是各会话相加`);
      if (book.id === 'all' && S.calBusy && report.books.every((b) => b.stats.calBusy)) {
        const parts = report.books.map((b) => b.stats.totals.activeMs);
        if (T.activeMs > parts.reduce((x, y) => x + y, 0)) problems.push(`all · 全年时长比各家相加还多`);
        if (T.activeMs < Math.max(...parts)) problems.push(`all · 全年时长比其中一家还少`);
      }
    }
  } finally {
    setLang(before);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { demoReport } = await import('../src/node/demo.js');
  const args = process.argv.slice(2);
  const li = args.indexOf('--lang');
  const langs = li >= 0 ? [args.splice(li, 2)[1]] : ['zh', 'en'];
  const ri = args.indexOf('--real');
  let real = null;
  if (ri >= 0) {
    args.splice(ri, 1);
    const { produce } = await import('../src/node/engine.js');
    real = await produce({});
  }
  let bad = 0;
  for (const L of langs) {
    const report = real ? useLang(real, L) : demoReport({ lang: L });
    const probs = auditReport(report, L);
    // 额外的网页文字：按聚合版的标准写法查。网页上还有「各家」「项目」「模型」分开列的数，
    // 那是另一个量（某一家的消息、某个项目的天数），允许它们等于对应那一家 / 项目 / 模型的标准写法。
    for (const f of args) {
      setLang(L);
      const C = canon(report, report.all);
      const per = report.books.map((b) => canon(report, b));
      const S = report.all.stats;
      for (const k of ['msgs', 'days', 'you', 'tokens', 'sessions']) C[k] = [C[k], ...per.map((x) => x[k])];
      C.days.push(...S.projects.map((p) => String(p.days)));
      C.tokens.push(...S.models.flatMap((m) => [num(m.in + m.cr + m.cw), num(m.out)]));
      const must = Object.fromEntries(MUST.filter(([, w]) => w.some((x) => !x.includes('卡片:'))).map(([k]) => [k, [].concat(canon(report, report.all)[k])[0]]));
      for (const p of auditTexts({ [f]: fs.readFileSync(f, 'utf8') }, C, L)) probs.push(p);
      for (const [k, v] of Object.entries(must)) if (v != null && !fs.readFileSync(f, 'utf8').includes(v)) probs.push(`${f} 里没写「${v}」（${k}）`);
    }
    console.log(`[${L}] ${probs.length ? probs.length + ' 处对不上' : '全部对得上'}`);
    for (const p of probs) console.log('  ' + p);
    bad += probs.length;
  }
  process.exit(bad ? 1 : 0);
}
