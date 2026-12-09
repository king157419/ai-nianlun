// 统计的「一小份」：读取器吐出一条条事件，这里把它们累加成可以互相合并的统计。
// 多个进程各算各的，最后 merge 到一起。
//
// 事件长这样（字段都可省）：
//   { k:'u', sid, t, text, cwd }                       人亲手发的一句话
//   { k:'a', sid, t, model, in, out, cr, cw, chars }   AI 的一次回复（in 不含缓存读写；可带 cw1h：cw 里 1 小时档的部分）
//   { k:'t', sid, t, name, file, add, del, cmd }       AI 的一次动手（读文件、改文件、跑命令…）
//   { k:'s', sid, t, title, cwd }                      会话的补充信息
//   sub:true 表示这是子代理里发生的，不算进「对话次数」

import { modelKey } from './model.js';
import { analyze, estTokens, isGoodQuote, naturalMix, pruneCounts, sayingsOf, textLength } from './text.js';
import { dayIndex } from './time.js';
import { h53 } from './util.js';

const GAP = 5 * 60 * 1000; // 两次动静隔 5 分钟以内，算一直在一起

// 「一晚」到早上 6 点为止：0–5 点的动静算前一晚的延续，比当天 23 点还晚。
// 最晚收工、会话几点结束都按这一条算，几处说的是同一个钟点。
export const NIGHT_END = 6;
export const lateScore = (h, min) => (h < NIGHT_END ? 1440 : 0) + h * 60 + min;

// 某一天忙了多久（0.1.9）：和会话时长同一个口径——同一个会话里相邻两次动静隔不到 5 分钟（GAP），这段时间就算在忙；
// 这些时间段按 1 分钟一格标到所在那天（当地时间一天 1440 格，跨零点的拆到两天），所有会话、所有工具、多台电脑取并集，
// 几个窗口同时开着只算一次。孤立的一条动静（前后都隔 5 分钟以上）也记它那 1 格。子代理里的动静不算（会话时长也不算它）。
// 存在 days[日期].bm：忙碌的时间段 [起, 止, 起, 止, …]（当天第几分钟，止不含，按先后排、互不相连）。
// 没有 bm 的日子（旧缓存、0.1.9 之前导出的文件并进来的；那时的 b 是 5 分钟一格，太粗，不再用）就是不知道，界面上那一行不写。
export const SLOT_MIN = 1;
const DAY_SLOTS = 1440;
const GAP_SLOTS = GAP / 60000;
// 往时间段列表里加一段 [a, z)，和挨着、重叠的合成一段
export function addRange(r, a, z) {
  const n = r.length >> 1;
  if (!n || a > r[r.length - 1]) {
    r.push(a, z);
    return r;
  }
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r[2 * mid + 1] < a) lo = mid + 1;
    else hi = mid;
  }
  let j = lo;
  let na = a;
  let nz = z;
  while (j < n && r[2 * j] <= z) {
    if (r[2 * j] < na) na = r[2 * j];
    if (r[2 * j + 1] > nz) nz = r[2 * j + 1];
    j++;
  }
  r.splice(2 * lo, 2 * (j - lo), na, nz);
  return r;
}
// 两天的忙碌时间段取并集；有一边不知道（旧版导出没有 bm）就是 null
export function orBusy(x, y) {
  if (!Array.isArray(x) || !Array.isArray(y)) return null;
  const r = x.slice();
  for (let i = 0; i + 1 < y.length; i += 2) addRange(r, y[i], y[i + 1]);
  return r;
}
// 第 s 格是不是已经标成在忙
function slotBusy(bm, s) {
  for (let i = 0; i + 1 < bm.length; i += 2) if (bm[i] <= s && s < bm[i + 1]) return true;
  return false;
}
// 这一天的第 a 格到第 z 格（含）标成在忙
function markSlots(sh, key, a, z) {
  const day = sh.days[key];
  if (day && day.bm) addRange(day.bm, a, z + 1);
}
// 会话里从上一次动静 pl 到这一次 p（中间隔不到 5 分钟）都在忙：标上 [上一次那格, 这一次那格)，跨零点拆到两天。
// 这一次那格不标——它要么是下一段的开头、要么就是这段收尾的那一分钟，这样一段连着的动静标出来的格数不超过它的干活时长 + 1 分钟。
// 一段的头一条另外标它那 1 格（孤立的一条也就有 1 格）。过零点时这一次正好在 0 点那一分钟，也给新的一天标上那 1 格，免得那天一格都没有。
// 夏令时那一跳钟点对不上（同一天倒着走、或者一下子跨出去一个小时）就只标这一次那 1 格
function markRun(sh, pl, p) {
  const sl = pl.h * 60 + pl.min;
  const st = p.h * 60 + p.min;
  if (pl.key === p.key && st >= sl && st - sl <= GAP_SLOTS + 1) {
    if (st > sl) markSlots(sh, p.key, sl, st - 1);
  } else if (pl.key !== p.key && DAY_SLOTS - sl + st <= GAP_SLOTS + 1) {
    markSlots(sh, pl.key, sl, DAY_SLOTS - 1);
    markSlots(sh, p.key, 0, Math.max(0, st - 1));
  } else markSlots(sh, p.key, st, st);
}
// 忙了几分钟 → 毫秒
export function busyMs(bm) {
  if (!Array.isArray(bm)) return 0;
  let n = 0;
  for (let i = 0; i + 1 < bm.length; i += 2) n += bm[i + 1] - bm[i];
  return n * SLOT_MIN * 60000;
}
// 这一天第一格、最后一格在忙的是第几格，和中间最长的一段空档（gapA 起、gapZ 止，[gapA, gapZ) 这几格都没动静；没有空档时两个都是 0）
export function busySpan(bm) {
  if (!Array.isArray(bm) || bm.length < 2) return null;
  let gapA = 0;
  let gapZ = 0;
  for (let i = 2; i + 1 < bm.length; i += 2) {
    if (bm[i] - bm[i - 1] > gapZ - gapA) {
      gapA = bm[i - 1];
      gapZ = bm[i];
    }
  }
  return { s0: bm[0], s1: bm[bm.length - 1] - 1, gapA, gapZ };
}

export function newShard(src) {
  return {
    src,
    // uchars 你亲手打的字数；utok 按这些字估出来的令牌数（不是精确值）
    // han / lat：你亲手打的话里自然语言部分的汉字数、英文词数（剔掉代码和路径，见 text.js 的 naturalMix）
    n: { u: 0, a: 0, tool: 0, in: 0, out: 0, cr: 0, cw: 0, chars: 0, uchars: 0, utok: 0, han: 0, lat: 0, add: 0, del: 0, sub: 0 },
    days: {},
    hours: new Array(24).fill(0),
    hoursUTC: new Array(24).fill(0),
    wh: new Array(168).fill(0),
    sessions: {},
    models: {},
    tools: {},
    acts: {},
    exts: {},
    files: {}, // 改过的文件：路径 → [改了几次, 加了几行, 删了几行, 所属项目]
    fileCount: 0,
    projects: {},
    // 多窗并行：当地时间每 10 分钟一格（'2026-11-17T84' = 那天第 84 个 10 分钟，即 14:00–14:10），
    // 记下这一格里你发过消息的会话（存会话编号的摘要，不存原编号）。合并时取并集，同一个会话只算一次
    par: {},
    // 同一个文件同一天改了几次：'2026-11-17|文件路径的摘要' → 次数（花絮「同一个文件一天里被改 N 次」用；只存摘要，不存路径）
    fday: {},
    cmds: {},
    words: {},
    phrases: {},
    // 口头禅（0.1.10 起）：你在句子里反复出现的说法 → [一共几次, 第几天, 第几天, ...]（天是一年里的第几天，从 0 起，从小到大）。
    // 只存片段本身和这两样数，不存原句；表太大时按天数砍（见 pruneSay）
    say: {},
    mood: {},
    first: null,
    firstGood: null, // 今年第一句「像样的话」（跳过「继续」「好的」这类）
    last: null,
    night: null,
    nightGood: null, // 深夜里最晚的一句像样的话
    late: null, // 最晚收工（旧版缓存里有；现在按会话算，见 lateScore 和 stats.js）
    longest: null,
    ever: { t0: 0, t1: 0 },
    years: {},
    meta: { files: 0, bytes: 0, bad: 0 },
    notes: [],
  };
}

function clip(s, n = 120) {
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// 一条命令里真正在跑的那个程序名：跳过开头的 cd、环境变量，路径只留文件名
export function cmdName(cmd) {
  let s = String(cmd).trim();
  for (let i = 0; i < 3; i++) {
    const m = /^(cd|pushd|set|export)\s+[^&;|]*(&&|;)\s*/.exec(s) || /^(sudo|time|timeout\s+\d+\S*|\w+=\S+)\s+/.exec(s) || /^[&(]\s*/.exec(s);
    if (!m) break;
    s = s.slice(m[0].length);
  }
  const m = /^["']?([^\s"'|;&<>]+)/.exec(s);
  if (!m) return '';
  let name = m[1].replace(/\\/g, '/');
  name = name.slice(name.lastIndexOf('/') + 1).replace(/\.(exe|cmd|bat|ps1|sh)$/i, '').toLowerCase();
  if (!/^[a-z][\w.+-]{1,24}$/.test(name)) return '';
  // git、npm 这类带子命令的，带上子命令（git status、npm run dev）；脚本文件名之类不带，免得露出项目里的名字
  if (SUBCMD.has(name)) {
    const words = s.slice(m[0].length).trim().split(/\s+/).filter((w) => !w.startsWith('-'));
    const ok = (w) => w && /^[a-z][a-z0-9:-]{1,15}$/.test(w);
    if (ok(words[0])) {
      const runner = /^(npm|pnpm|yarn|bun)$/.test(name);
      name += ' ' + words[0];
      if (runner && words[0] === 'run' && ok(words[1])) name += ' ' + words[1];
    }
  }
  return name;
}

const SUBCMD = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'docker', 'kubectl', 'uv', 'pip', 'pip3', 'gh', 'conda', 'dotnet', 'poetry', 'deno', 'brew', 'winget', 'vercel', 'wrangler']);

// 动手归成四类：读（读文件、搜索）/ 改（改、写）/ 跑命令 / 其他
export function actGroup(act) {
  return act === 'read' || act === 'search' ? 0 : act === 'edit' || act === 'write' ? 1 : act === 'run' ? 2 : 3;
}

export function projKey(cwd) {
  if (!cwd) return '';
  return String(cwd).replace(/\\/g, '/').replace(/\/+$/, '');
}

export function addEvent(sh, ev, clock, year) {
  const t = ev.t;
  if (!(t > 9e11 && t < 4e12)) return; // 2001 年到 2096 年之外的都当坏数据
  const p = clock.parts(t);
  if (!sh.ever.t0 || t < sh.ever.t0) sh.ever.t0 = t;
  if (t > sh.ever.t1) sh.ever.t1 = t;
  if ((ev.k === 'u' && !ev.sub) || (ev.k === 'a' && !ev.more)) {
    const yr = sh.years[p.y] || (sh.years[p.y] = { u: 0, a: 0 });
    yr[ev.k]++;
  }
  if (p.y !== year) return;

  const day = sh.days[p.key] || (sh.days[p.key] = { u: 0, a: 0, tool: 0, out: 0, t0: t, t1: t, night: 0, bm: [] });
  if (t < day.t0) day.t0 = t;
  if (t > day.t1) day.t1 = t;
  if (!ev.sub) day.own = 1; // 这一天有人自己在用（不只是后台程序或子代理在跑）

  const sid = ev.sid || 'unknown';
  let se = null;
  if (!ev.sub) {
    se = sh.sessions[sid];
    // runs：这个会话断成了几段（相邻两次动静隔 5 分钟以上就断开）。忙碌格子每段最多比干活时长多出 1 格（见 markRun），数字自查用
    if (!se) {
      se = sh.sessions[sid] = { t0: t, t1: t, lt: t, act: 0, runs: 1, u: 0, a: 0, tool: 0, out: 0, cwd: '', title: '' };
      markSlots(sh, p.key, p.h * 60 + p.min, p.h * 60 + p.min);
    }
    // 那一夜回放：你最近一次开口是几点（cu），从那以后它动了几次手（cn：读 / 改 / 跑命令 / 其他）。
    // 事件大体按先后来；比 cu 还早的动手不算（那是你开口之前的事）
    if (ev.k === 'u') {
      if (!se.cu || t >= se.cu) {
        se.cu = t;
        se.cn = [0, 0, 0, 0];
      }
    } else if (ev.k === 't' && se.cu && t >= se.cu) (se.cn || (se.cn = [0, 0, 0, 0]))[actGroup(ev.act)]++;
    // 这个会话里最晚的一次动静（你的消息、它的回复和动手都算）：最晚收工从这里挑。
    // 同时记下那一刻往回看：你最后一句话是几点（lu）、之后它动手几次（n）——「那一夜」和最晚收工是同一个时刻
    const ls = lateScore(p.h, p.min);
    if (!se.late || ls > se.late.score || (ls === se.late.score && t >= se.late.t)) se.late = { t, score: ls, h: p.h, min: p.min, lu: se.cu || 0, n: se.cn ? se.cn.slice() : [0, 0, 0, 0] };
    if (t < se.t0) se.t0 = t;
    if (t > se.t1) se.t1 = t;
    // 忙碌格子跟着干活时长走：隔不到 5 分钟的这一段整段标上；隔得远就是新的一段，只标这一条那 1 格。
    // 比上一次动静还早的（记录顺序乱了，干活时长不算它）也只标它那 1 格，算作单独的一段
    if (t > se.lt) {
      const gap = t - se.lt;
      if (gap < GAP) {
        se.act += gap;
        markRun(sh, clock.parts(se.lt), p);
      } else {
        se.runs = (se.runs || 0) + 1;
        markSlots(sh, p.key, p.h * 60 + p.min, p.h * 60 + p.min);
      }
      se.lt = t;
    } else if (t < se.lt) {
      const s0 = p.h * 60 + p.min;
      if (day.bm && !slotBusy(day.bm, s0)) {
        se.runs = (se.runs || 0) + 1;
        markSlots(sh, p.key, s0, s0);
      }
    }
    if (ev.cwd && !se.cwd) se.cwd = projKey(ev.cwd);
    if (ev.title && (!se.title || ev.force)) se.title = clip(ev.title, 60);
  } else {
    sh.n.sub++;
  }

  const pk = projKey(ev.cwd || (se && se.cwd));
  let pj = null;
  if (pk) {
    pj = sh.projects[pk] || (sh.projects[pk] = { u: 0, a: 0, tool: 0, out: 0, t0: t, t1: t, days: {} });
    if (t < pj.t0) pj.t0 = t;
    if (t > pj.t1) pj.t1 = t;
    // 这个项目这一天：有人自己在用就记下这天，值是那天你在这个项目里发了几条消息（最忙那天在忙什么用）
    if (!ev.sub) pj.days[p.key] = (pj.days[p.key] || 0) + (ev.k === 'u' ? 1 : 0);
  }

  switch (ev.k) {
    case 'u': {
      if (ev.sub) break;
      sh.n.u++;
      day.u++;
      if (ev.hist) day.hu = (day.hu || 0) + 1; // 从输入历史找回来的（只剩你说的话，没有回复）
      se.u++;
      // 这个会话里你最后一次开口（几点）：睡前派完活、它接着干了多久，看这里和会话结束的差
      if (!se.lu || t >= se.lu) {
        se.lu = t;
        se.luh = p.h;
      }
      if (pj) pj.u++;
      {
        const slot = p.key + 'T' + (p.h * 6 + Math.floor(p.min / 10));
        const id = h53(sh.src + '|' + sid).toString(36);
        const cell = sh.par[slot] || (sh.par[slot] = []);
        if (!cell.includes(id)) cell.push(id);
      }
      sh.hours[p.h]++;
      sh.hoursUTC[Math.floor(t / 3600000) % 24]++;
      sh.wh[p.wd * 24 + p.h]++;
      if (p.h < 5) day.night = 1;
      const text = ev.text;
      if (text) {
        // ulen / utok：调用方可以直接给出这句话的字数和估算令牌（演示数据用，保证中英文界面数字一样）
        const len = ev.ulen != null ? ev.ulen : textLength(text);
        sh.n.uchars += len;
        sh.n.utok = (sh.n.utok || 0) + (ev.utok != null ? ev.utok : estTokens(text));
        const mix = naturalMix(text);
        sh.n.han = (sh.n.han || 0) + mix.han;
        sh.n.lat = (sh.n.lat || 0) + mix.lat;
        analyze(text, sh);
        addSayings(sh, text, p.key);
        if (!sh.first || t < sh.first.t) sh.first = { t, text: clip(text), sid };
        const good = isGoodQuote(text);
        if (good && (!sh.firstGood || t < sh.firstGood.t)) sh.firstGood = { t, text: clip(text), sid };
        if (!sh.last || t > sh.last.t) sh.last = { t, text: clip(text), sid };
        // cjk：这句是不是中文写的（中文按字数，英文按词数，单位跟着换）
        if (!sh.longest || len > sh.longest.len) sh.longest = { t, len, text: clip(text, 90), cjk: /[\u2e80-\u9fff]/.test(text) };
        if (p.h >= 22 || p.h < 5) {
          const score = (p.h < 5 ? 1440 : 0) + p.h * 60 + p.min;
          if (!sh.night || score > sh.night.score) sh.night = { t, score, text: clip(text, 90), h: p.h, min: p.min };
          if (good && (!sh.nightGood || score > sh.nightGood.score)) sh.nightGood = { t, score, text: clip(text, 90), h: p.h, min: p.min };
        }
      } else {
        if (!sh.first || t < sh.first.t) sh.first = { t, text: '', sid };
        if (!sh.last || t > sh.last.t) sh.last = { t, text: '', sid };
        if (p.h >= 22 || p.h < 5) {
          const score = (p.h < 5 ? 1440 : 0) + p.h * 60 + p.min;
          if (!sh.night || score > sh.night.score) sh.night = { t, score, text: '', h: p.h, min: p.min };
        }
      }
      break;
    }
    case 'a': {
      // more:true 表示同一条回复的补充（后到的字数、令牌差额），不再算一次回复
      const fresh = !ev.more;
      if (fresh) {
        sh.n.a++;
        day.a++;
      }
      const out = ev.out || 0;
      sh.n.in += ev.in || 0;
      sh.n.out += out;
      sh.n.cr += ev.cr || 0;
      sh.n.cw += ev.cw || 0;
      sh.n.chars += ev.chars || 0;
      day.out += out;
      if (se) {
        if (fresh) se.a++;
        se.out += out;
      }
      if (pj) {
        if (fresh) pj.a++;
        pj.out += out;
      }
      const mk = modelKey(ev.model); // 同一个模型的思考强度、上下文、编排模式变体合成一个（见 model.js）
      if (mk) {
        const m = sh.models[mk] || (sh.models[mk] = { a: 0, out: 0, in: 0, cr: 0, cw: 0, m: new Array(12).fill(0) });
        if (fresh) {
          m.a++;
          m.m[p.m - 1]++;
        }
        if (!ev.sub && (!m.t0 || t < m.t0)) m.t0 = t; // 第一次用上这个模型（看哪天换的主力）
        m.out += out;
        m.in += ev.in || 0;
        m.cr += ev.cr || 0;
        m.cw += ev.cw || 0;
        if (ev.cw1h) m.cw1h = (m.cw1h || 0) + ev.cw1h; // 缓存写里按 1 小时档存的那部分（计价更贵）
      }
      break;
    }
    case 't': {
      sh.n.tool++;
      day.tool++;
      if (se) se.tool++;
      if (pj) pj.tool++;
      const name = ev.name || '其他';
      sh.tools[name] = (sh.tools[name] || 0) + 1;
      const act = ev.act || 'other';
      sh.acts[act] = (sh.acts[act] || 0) + 1;
      if (ev.add) sh.n.add += ev.add;
      if (ev.del) sh.n.del += ev.del;
      if (ev.file && (ev.add || ev.del || ev.edit)) {
        const f = String(ev.file).replace(/\\/g, '/');
        const dot = f.lastIndexOf('.');
        const slash = f.lastIndexOf('/');
        const ext = dot > slash + 1 ? f.slice(dot + 1).toLowerCase() : '';
        if (ext && ext.length <= 8) {
          const e = sh.exts[ext] || (sh.exts[ext] = { n: 0, add: 0 });
          e.n++;
          e.add += ev.add || 0;
        }
        const fe = sh.files[f];
        const fk = p.key + '|' + h53(f).toString(36);
        sh.fday[fk] = (sh.fday[fk] || 0) + 1;
        if (fe) {
          fe[0]++;
          fe[1] += ev.add || 0;
          fe[2] += ev.del || 0;
          if (!fe[3] && pk) fe[3] = pk;
        } else if (sh.fileCount < 40000) {
          sh.files[f] = [1, ev.add || 0, ev.del || 0, pk || ''];
          sh.fileCount++;
        }
      }
      if (ev.cmd) {
        const c = cmdName(ev.cmd);
        if (c) sh.cmds[c] = (sh.cmds[c] || 0) + 1;
      }
      break;
    }
    case 's':
      break;
  }
}

// ---------- 口头禅的计数 ----------
// 一条消息里抽出来的片段（text.js 的 sayingsOf），每个记一次、记下这一天。
// 读的过程中表超过 SAY_CAP 条就按天数砍到 SAY_KEEP 条（天数一样看次数），省内存；
// 只出现过一两天的片段本来就当不了口头禅，砍掉不影响前几名
export const SAY_CAP = 60000;
export const SAY_KEEP = 20000;
export const SAY_SHIP = 6000; // 一组文件读完交回去、写进缓存时最多留几条
const sayKeys = new WeakMap(); // 每张表现在有几条（不用每次数一遍）

export function addSayings(sh, text, key) {
  const list = sayingsOf(text);
  if (!list.length) return;
  if (!sh.say) sh.say = {};
  const d = dayIndex(key);
  let k = sayKeys.get(sh.say);
  if (k == null) k = Object.keys(sh.say).length;
  for (const s of list) {
    const e = sh.say[s];
    if (!e) {
      sh.say[s] = [1, d];
      k++;
    } else {
      e[0]++;
      addDay(e, d);
    }
  }
  if (k > SAY_CAP) {
    sh.say = pruneSay(sh.say, SAY_KEEP);
    k = Object.keys(sh.say).length;
  }
  sayKeys.set(sh.say, k);
}

// 把第 d 天并进 [次数, 天, 天, ...]（天从小到大、不重复）。记录大体按先后来，多半直接接在最后
function addDay(e, d) {
  const last = e[e.length - 1];
  if (e.length === 1 || d > last) return void e.push(d);
  if (d === last) return;
  let lo = 1;
  let hi = e.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (e[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  if (e[lo] !== d) e.splice(lo, 0, d);
}

// 两份天数取并集
function unionDays(x, y) {
  const out = [x[0] + y[0]];
  let i = 1;
  let j = 1;
  while (i < x.length || j < y.length) {
    if (j >= y.length || (i < x.length && x[i] < y[j])) out.push(x[i++]);
    else if (i >= x.length || y[j] < x[i]) out.push(y[j++]);
    else {
      out.push(x[i]);
      i++;
      j++;
    }
  }
  return out;
}

// 按天数（一样看次数，再一样按字）留前 keep 条
export function pruneSay(map, keep) {
  const keys = Object.keys(map || {});
  if (keys.length <= keep) return map || {};
  keys.sort((a, b) => map[b].length - map[a].length || map[b][0] - map[a][0] || (a < b ? -1 : 1));
  const out = {};
  for (let i = 0; i < keep; i++) out[keys[i]] = map[keys[i]];
  return out;
}

// 并进来：天数取并集、次数相加。旧缓存、旧导出没有 say 的照样能合（那部分算不进口头禅）
function mergeSay(a, b) {
  if (!a.say) a.say = {};
  const add = b.say;
  if (!add) return;
  let k = sayKeys.get(a.say);
  if (k == null) k = Object.keys(a.say).length;
  for (const s in add) {
    const x = a.say[s];
    const y = add[s];
    if (!Array.isArray(y) || y.length < 2) continue;
    if (x) a.say[s] = unionDays(x, y);
    else {
      a.say[s] = y.slice();
      k++;
    }
  }
  if (k > SAY_CAP) {
    a.say = pruneSay(a.say, SAY_KEEP);
    k = Object.keys(a.say).length;
  }
  sayKeys.set(a.say, k);
}

// 进程之间传递前先瘦身
export function compactShard(sh) {
  sh.say = pruneSay(sh.say || {}, SAY_SHIP);
  sh.words = pruneCounts(sh.words, 3000);
  sh.phrases = pruneCounts(sh.phrases, 1500);
  sh.cmds = pruneCounts(sh.cmds, 300);
  sh.fday = pruneCounts(sh.fday || {}, 2000);
  return sh;
}

function sumInto(a, b) {
  for (const k in b) a[k] = (a[k] || 0) + b[k];
}

function pick(a, b, better) {
  if (!a) return b;
  if (!b) return a;
  return better(a, b) ? a : b;
}

// 把 b 并进 a
export function mergeShard(a, b) {
  sumInto(a.n, b.n);
  for (const k in b.days) {
    const x = a.days[k];
    const y = b.days[k];
    if (!x) {
      const d = (a.days[k] = { ...y });
      delete d.b; // 0.1.9 试过的 5 分钟格子，不再用
      if (Array.isArray(y.bm)) d.bm = y.bm.slice();
    } else {
      x.u += y.u;
      if (y.hu) x.hu = (x.hu || 0) + y.hu; // 从输入历史找回来的那几条
      x.a += y.a;
      x.tool += y.tool;
      x.out += y.out;
      x.t0 = Math.min(x.t0, y.t0);
      x.t1 = Math.max(x.t1, y.t1);
      x.night = x.night || y.night;
      if (y.own) x.own = 1;
      // 忙碌时间段取并集；有一边不知道（旧版导出没有 bm），合起来也不知道
      const bm = orBusy(x.bm, y.bm);
      if (bm) x.bm = bm;
      else delete x.bm;
      delete x.b;
    }
  }
  for (let i = 0; i < 24; i++) {
    a.hours[i] += b.hours[i];
    a.hoursUTC[i] += (b.hoursUTC && b.hoursUTC[i]) || 0;
  }
  for (let i = 0; i < 168; i++) a.wh[i] += b.wh[i];
  for (const k in b.sessions) {
    const x = a.sessions[k];
    const y = b.sessions[k];
    if (!x) a.sessions[k] = { ...y };
    else {
      x.t0 = Math.min(x.t0, y.t0);
      x.t1 = Math.max(x.t1, y.t1);
      x.lt = Math.max(x.lt, y.lt);
      x.act += y.act;
      x.runs = (x.runs || 0) + (y.runs || 0);
      x.u += y.u;
      x.a += y.a;
      x.tool += y.tool;
      x.out += y.out;
      x.cwd = x.cwd || y.cwd;
      x.title = x.title || y.title;
      x.late = pick(x.late, y.late, (p, q) => p.score >= q.score);
      if (y.lu && (!x.lu || y.lu > x.lu)) {
        x.lu = y.lu;
        x.luh = y.luh;
      }
    }
  }
  for (const k in b.models) {
    const x = a.models[k];
    const y = b.models[k];
    if (!x) {
      a.models[k] = { a: y.a, out: y.out, in: y.in || 0, cr: y.cr || 0, cw: y.cw || 0, m: y.m.slice() };
      if (y.cw1h) a.models[k].cw1h = y.cw1h;
      if (y.t0) a.models[k].t0 = y.t0;
    } else {
      x.a += y.a;
      x.out += y.out;
      x.in = (x.in || 0) + (y.in || 0);
      x.cr = (x.cr || 0) + (y.cr || 0);
      x.cw = (x.cw || 0) + (y.cw || 0);
      if (y.cw1h) x.cw1h = (x.cw1h || 0) + y.cw1h;
      if (y.t0 && (!x.t0 || y.t0 < x.t0)) x.t0 = y.t0;
      for (let i = 0; i < 12; i++) x.m[i] += y.m[i];
    }
  }
  sumInto(a.tools, b.tools);
  sumInto(a.acts, b.acts || {});
  for (const k in b.exts) {
    const x = a.exts[k] || (a.exts[k] = { n: 0, add: 0 });
    x.n += b.exts[k].n;
    x.add += b.exts[k].add;
  }
  for (const k in b.files) {
    const x = a.files[k];
    const y = b.files[k];
    if (x) {
      x[0] += y[0];
      x[1] += y[1];
      x[2] += y[2];
      x[3] = x[3] || y[3];
    } else if (a.fileCount < 80000) {
      a.files[k] = y.slice();
      a.fileCount++;
    }
  }
  for (const k in b.projects) {
    const x = a.projects[k];
    const y = b.projects[k];
    if (!x) a.projects[k] = { ...y, days: { ...y.days } };
    else {
      x.u += y.u;
      x.a += y.a;
      x.tool += y.tool;
      x.out += y.out;
      x.t0 = Math.min(x.t0, y.t0);
      x.t1 = Math.max(x.t1, y.t1);
      sumInto(x.days, y.days);
    }
  }
  // 旧版缓存、0.1.4 导出的文件没有 par：照样能合，只是那部分算不进多窗并行
  if (!a.par) a.par = {};
  for (const k in b.par || {}) {
    const x = a.par[k];
    if (!x) a.par[k] = b.par[k].slice();
    else for (const id of b.par[k]) if (!x.includes(id)) x.push(id);
  }
  // 旧缓存、0.1.5 以前导出的文件没有 fday：照样能合
  if (!a.fday) a.fday = {};
  sumInto(a.fday, b.fday || {});
  sumInto(a.cmds, b.cmds);
  sumInto(a.words, b.words);
  sumInto(a.phrases, b.phrases);
  mergeSay(a, b);
  sumInto(a.mood, b.mood);
  a.first = pick(a.first, b.first, (x, y) => x.t <= y.t);
  a.firstGood = pick(a.firstGood, b.firstGood, (x, y) => x.t <= y.t);
  a.nightGood = pick(a.nightGood, b.nightGood, (x, y) => x.score >= y.score);
  a.last = pick(a.last, b.last, (x, y) => x.t >= y.t);
  a.night = pick(a.night, b.night, (x, y) => x.score >= y.score);
  a.late = pick(a.late, b.late, (x, y) => x.score >= y.score);
  a.longest = pick(a.longest, b.longest, (x, y) => x.len >= y.len);
  if (b.ever.t0 && (!a.ever.t0 || b.ever.t0 < a.ever.t0)) a.ever.t0 = b.ever.t0;
  if (b.ever.t1 > a.ever.t1) a.ever.t1 = b.ever.t1;
  for (const y in b.years) {
    const x = a.years[y] || (a.years[y] = { u: 0, a: 0 });
    x.u += b.years[y].u;
    x.a += b.years[y].a;
  }
  sumInto(a.meta, b.meta);
  for (const n of b.notes || []) if (!a.notes.some((x) => x.kind === n.kind)) a.notes.push(n);
  return a;
}
