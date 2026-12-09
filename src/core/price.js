// 按模型名把令牌折算成钱。只是估算：很多人是包月订阅，实际花的钱和这里算的不是一回事。
//
// 价格以 CC Switch 为准（github.com/farion1231/cc-switch）：
//   1. 价格表：prices-ccswitch.js，原样抄自它的默认价格表；用户电脑上装了 CC Switch 的，
//      由 src/node/prices.js 读它的 ~/.cc-switch/model-pricing.json 作为覆盖，经 prices 参数传进来。
//   2. 模型名怎么对到表里：照它的 services/usage_stats.rs（model_pricing_candidates、lookup_model_pricing）
//      先精确匹配一串候选名（去供应商前缀、去日期尾巴、去推理档位后缀、Claude 的点号换横线等），
//      都不中再按「候选名-」开头找最短的那条（只对 gpt-/gemini-/claude- 这类家族、且横线够多的名字）。
//   3. 算法：照它的 proxy/usage/calculator.rs：
//      输入、输出、缓存读、缓存写都是 令牌 × 单价 ÷ 百万；缓存写的 1 小时档按 5 分钟档单价的 1.6 倍；
//      倍率取 1（CC Switch 的成本倍率是给转发供应商加价用的，本机记录没有这一层）。
//      OpenAI、Codex、Gemini 那种「输入令牌里含缓存」的口径，各家读取器已经先扣掉缓存读写再交出来
//      （见 docs/读取器约定.md），这里的 in 一律是新鲜输入，不再扣，免得扣两遍。
//
// CC Switch 认不出、但名字形状一看就知道是哪个模型的，用 ALIAS 指到它表里的那一条；
// 它表里根本没有的模型，用本项目原来的 OWN 表（2026-12-04 对照各家官方价格页核对，来源见 OWN 上方）。
// 名字以 -free 结尾的免费模型按 0 元算，算「认出了」；实在查不到的不算钱，单独计数。

import { CCSWITCH_ROWS } from './prices-ccswitch.js';

export const USD_CNY = 6.7; // 1 美元约合 6.7 元人民币（2026 年 12 月初中间价约 6.705，取整，固定不变）
export const CW_1H_RATE = 1.6; // 缓存写 1 小时档 = 5 分钟档单价 × 1.6（CC Switch calculator.rs）

// ---------------- CC Switch 的匹配规则（照 usage_stats.rs 移植） ----------------

const REASONING_EFFORT_SUFFIXES = ['-minimal', '-low', '-medium', '-high', '-xhigh'];
const NON_ANTHROPIC_MARKERS = ['abab', 'ark-code', 'arctic', 'astron', 'codex', 'command-r', 'deepseek', 'doubao', 'ernie', 'gemini', 'gemma', 'glm', 'gpt', 'grok', 'hermes', 'hy3', 'hunyuan', 'jamba', 'kimi', 'lfm', 'llama', 'longcat', 'mercury', 'mimo', 'minimax', 'mistral', 'mixtral', 'moonshot', 'nemotron', 'nova-', 'openai', 'qianfan', 'qwen', 'seed-', 'solar', 'stepfun'];
const PREFIX_MATCH_FAMILIES = ['gpt-', 'gemini-', 'deepseek-', 'qwen-', 'glm-', 'kimi-', 'minimax-'];
const HYDROGEN_ALIASES = ['gemini-4-hydrogen-tiered', 'gemini-4-hydrogen-orchestrator', 'gemini-flash-worker-agy'];

// clean_model_id_for_pricing：取最后一个 / 之后、: 之前，@ 换成 -，小写，去掉 [1m] 标记
function cleanForPricing(name) {
  let s = String(name || '');
  const slash = s.lastIndexOf('/');
  if (slash >= 0) s = s.slice(slash + 1);
  s = s.split(':')[0].trim().replace(/@/g, '-').toLowerCase();
  return s.replace(/\[1m\]$/, '').trim();
}

// agy 记的是显示名（「Gemini 3.8 Flash (High)」），换成 ID 的样子（gemini-3.8-flash-high）；已经是 ID 的不动
function idOfDisplay(s) {
  if (!s.includes(' ')) return s;
  return s.replace(/ \(/g, '-').replace(/[()]/g, '').split(/\s+/).filter(Boolean).join('-');
}

const isPlaceholder = (s) => !s || s === 'unknown' || s === 'null' || s === 'none';

function stripNamespace(s) {
  const pos = s.lastIndexOf('claude-');
  if (pos > 0) return s.slice(pos);
  for (const mk of ['openai.', 'anthropic.', 'google.', 'moonshot.', 'moonshotai.', 'bedrock.', 'global.']) if (s.startsWith(mk)) return s.slice(mk.length);
  return null;
}

function stripClaudeNonAnthropic(s) {
  if (!s.startsWith('claude-')) return null;
  const rest = s.slice(7);
  return NON_ANTHROPIC_MARKERS.some((m) => rest.startsWith(m)) ? rest : null;
}

function stripBedrockVersion(s) {
  const i = s.lastIndexOf('-v');
  if (i <= 0) return null;
  const suf = s.slice(i + 2);
  return suf && /^\d+$/.test(suf) ? s.slice(0, i) : null;
}

function stripDate(s) {
  if (s.length > 11 && /-\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(0, -11);
  const i = s.lastIndexOf('-');
  if (i <= 0) return null;
  const suf = s.slice(i + 1);
  if (!/^\d+$/.test(suf)) return null;
  if (suf.length === 8) return s.slice(0, i);
  if (suf.length === 6) {
    const mo = +suf.slice(2, 4);
    const d = +suf.slice(4, 6);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return s.slice(0, i);
  }
  return null;
}

function stripEffort(s) {
  for (const suf of REASONING_EFFORT_SUFFIXES) if (s.length > suf.length && s.endsWith(suf)) return s.slice(0, -suf.length);
  return null;
}

function flashTieredBase(s) {
  const m = /^gemini-([\d.]+)-flash-tiered$/.exec(s);
  return m && m[1].split('.').every((p) => /^\d+$/.test(p)) ? `gemini-${m[1]}-flash` : null;
}

function stripClaudeThinking(s) {
  if (!s.startsWith('claude-') || stripClaudeNonAnthropic(s)) return null;
  if (!s.endsWith('-thinking')) return null;
  const base = s.slice(0, -9);
  return base.length > 7 ? base : null;
}

// model_pricing_candidates：按先后顺序排出要试的名字，每个带「可不可以前缀匹配」
export function candidates(name) {
  const cleaned = idOfDisplay(cleanForPricing(name));
  if (isPlaceholder(cleaned)) return [];
  const out = [];
  const queue = [{ id: cleaned, prefix: true }];
  while (queue.length) {
    const c = queue.shift();
    if (!c.id) continue;
    const had = out.find((x) => x.id === c.id);
    if (had) {
      if (!had.prefix && c.prefix) had.prefix = true;
      else continue;
    } else out.push({ ...c });
    const s = c.id;
    const push = (id) => id && queue.push({ id, prefix: c.prefix });
    push(stripNamespace(s));
    push(stripClaudeNonAnthropic(s));
    push(stripBedrockVersion(s));
    if (s.startsWith('claude-') && s.includes('.') && !stripClaudeNonAnthropic(s)) push(s.replace(/\./g, '-'));
    push(stripDate(s));
    push(stripEffort(s));
    const fb = flashTieredBase(s);
    if (fb) queue.push({ id: fb, prefix: false });
    if (HYDROGEN_ALIASES.includes(s)) queue.push({ id: 'gemini-4-hydrogen', prefix: false });
    push(stripClaudeThinking(s));
  }
  return out;
}

function prefixAllowed(s) {
  if (HYDROGEN_ALIASES.includes(s) || flashTieredBase(s)) return false;
  const dashes = (s.match(/-/g) || []).length;
  if (s.startsWith('claude-')) return dashes >= 3;
  if (['o1', 'o3', 'o4', 'o5'].some((p) => s.startsWith(p))) return dashes >= 1;
  return PREFIX_MATCH_FAMILIES.some((p) => s.startsWith(p)) && dashes >= 2;
}

// ---------------- 价格表（内置 + 用户本机覆盖） ----------------

// prices：{ models: [{ id, i, o, cr, cw }], deleted: [id] }，由 src/node/prices.js 从 CC Switch 的覆盖文件读来。
// 和 CC Switch 一样：覆盖同名的就改价，新名字追加在后，deleted 里的删掉。
function buildCatalog(prices) {
  const rows = new Map();
  let k = 0;
  for (const [id, , i, o, cr, cw] of CCSWITCH_ROWS) {
    const key = id.toLowerCase();
    if (!rows.has(key)) rows.set(key, { id, k: k++, p: { i, o, cr, cw, from: 'ccswitch' } });
  }
  let user = 0;
  if (prices && Array.isArray(prices.models)) {
    for (const m of prices.models) {
      if (!m || typeof m.id !== 'string' || !m.id.trim()) continue;
      const v = [m.i, m.o, m.cr, m.cw];
      if (!v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)) continue;
      const key = m.id.trim().toLowerCase();
      const old = rows.get(key);
      rows.set(key, { id: m.id.trim(), k: old ? old.k : k++, p: { i: m.i, o: m.o, cr: m.cr, cw: m.cw, from: 'user' } });
      user++;
    }
  }
  if (prices && Array.isArray(prices.deleted)) for (const d of prices.deleted) if (typeof d === 'string') rows.delete(d.trim().toLowerCase());
  // 前缀表：model_id 按长度、再按先后排，每个「到某个横线为止」的前缀记第一条
  const exact = new Map();
  const prefixes = new Map();
  const sorted = [...rows.entries()].sort((a, b) => a[0].length - b[0].length || a[1].k - b[1].k);
  for (const [key, r] of sorted) {
    for (let i = key.indexOf('-'); i !== -1; i = key.indexOf('-', i + 1)) {
      const pre = key.slice(0, i);
      if (!prefixes.has(pre)) prefixes.set(pre, r);
    }
    if (!exact.has(key)) exact.set(key, r);
  }
  return { exact, prefixes, user };
}

const BUILTIN = buildCatalog(null);
const cached = new WeakMap();
function catalogOf(prices) {
  if (!prices || typeof prices !== 'object') return BUILTIN;
  let c = cached.get(prices);
  if (!c) cached.set(prices, (c = buildCatalog(prices)));
  return c;
}

// lookup_model_pricing：先全部候选精确匹配，再按允许的候选前缀匹配
function lookupCC(name, cat) {
  const cs = candidates(name);
  for (const c of cs) {
    const r = cat.exact.get(c.id);
    if (r) return r;
  }
  for (const c of cs) {
    if (!c.prefix || !prefixAllowed(c.id)) continue;
    const r = cat.prefixes.get(c.id);
    if (r) return r;
  }
  return null;
}

// ---------------- 本项目补的认法 ----------------

// CC Switch 认不出、但能确定是它表里哪一条的名字
const ALIAS = [
  // Kimi Code 的记录里模型名只写「k3-256k」这样的短名（上下文长度不影响单价）
  [/^(kimi-?)?k3[.-]1.*highspeed/, 'kimi-k3.1-pro-highspeed'],
  [/^(kimi-?)?k3[.-]1(?!\d)/, 'kimi-k3.1-pro'],
  [/^(kimi-?)?k3(?!\d)/, 'kimi-k3'],
  // Antigravity 的调度模式（Orchestrator）没解析出实际模型时，只记模式名；按该模式的主模型估
  [/^(orchestrator-|gemini-pro-orchestrator-?)(argon|g1-pro)$/, 'gemini-4-argon'],
  [/^(orchestrator-|gemini-pro-orchestrator-?)neon$/, 'gemini-4-neon'],
  [/^(orchestrator-carbon|gemini-pro-orchestrator)$/, 'gemini-4-carbon'],
];

const P = (i, o, cr, cw) => ({ i, o, cr, cw: cw == null ? i : cw, from: 'own' });

// OWN：CC Switch 表里没有的模型，用本项目原来的价格（2026-12-04 对照各家官方价格页核对）：
//   Anthropic  platform.claude.com/docs/en/about-claude/pricing（缓存写按 5 分钟档，1.25 倍输入价）
//   OpenAI     developers.openai.com/api/docs/pricing（标准档、短上下文）
//   Google     aistudio.google.com/docs/pricing（付费标准档、20 万以内提示）
//   DeepSeek   api-docs.deepseek.com/quick_start/pricing（按高峰时段标价）
//   Moonshot   K2 系列官方页表格读不出，采用转述官方价目的数字
// 官方页上已经查不到的老模型，按同家族最接近的那一档算。cw 没写的按普通输入价算。
// 从上往下找，第一条匹配的算数。版本号的点和横线都认（4.8 / 4-8）。CC Switch 认得的名字根本走不到这里。
const OWN = [
  // ---- Anthropic ----
  [/(fable|mythos)-?5[.-]2(?!\d)/, P(8, 40, 0.2, 10)],
  [/(fable|mythos)-?5[.-]1(?!\d)/, P(10, 50, 0.25, 12.5)],
  [/fable|mythos/, P(10, 50, 1, 12.5)],
  [/opus-?5[.-]5(?!\d)/, P(4, 20, 0.2, 5)],
  [/opus-?5/, P(5, 25, 0.5, 6.25)],
  [/opus-?4[.-][5-9](?!\d)/, P(5, 25, 0.5, 6.25)],
  [/opus/, P(15, 75, 1.5, 18.75)], // Opus 4、4.1 和更早
  [/sonnet-?5[.-]5(?!\d)/, P(2, 10, 0.1, 2.5)],
  [/sonnet-?5/, P(2, 10, 0.2, 2.5)],
  [/sonnet/, P(3, 15, 0.3, 3.75)], // Sonnet 4.x 和更早
  [/haiku-?5/, P(0.1, 0.5, 0.01, 0.125)],
  [/haiku/, P(1, 5, 0.1, 1.25)], // Haiku 4.5；更早的按它算
  // ---- OpenAI ----
  [/gpt-?6[.-]2(?!\d).*astra/, P(8, 40, 0.4)],
  [/gpt-?6.*astra/, P(10, 50, 1)],
  [/gpt-?6.*cyber/, P(20, 100, 2)],
  [/gpt-?6[.-][12](?!\d).*sol/, P(2, 10, 0.1)],
  [/gpt-?6.*terra/, P(1, 5, 0.05)],
  [/gpt-?6.*luna/, P(0.1, 0.5, 0.01)],
  [/gpt-?6/, P(2, 10, 0.2)], // gpt-6-sol
  [/gpt-?5[.-]6(?!\d).*terra/, P(2, 12, 0.2)],
  [/gpt-?5[.-]6(?!\d).*luna/, P(0.2, 1.2, 0.02)],
  [/gpt-?5[.-]6(?!\d).*cyber/, P(12.5, 75, 1.25)],
  [/gpt-?5[.-]6(?!\d)/, P(5, 30, 0.5, 6.25)], // gpt-5.6-sol，缓存写 30 分钟档
  [/gpt-?5[.-]5(?!\d).*pro/, P(30, 180, 30)],
  [/gpt-?5[.-]5(?!\d)/, P(5, 30, 0.5)],
  [/gpt-?5[.-]4(?!\d).*pro/, P(30, 180, 30)],
  [/gpt-?5[.-]4(?!\d).*mini/, P(0.75, 4.5, 0.075)],
  [/gpt-?5[.-]4(?!\d).*nano/, P(0.2, 1.25, 0.02)],
  [/gpt-?5[.-]4(?!\d)/, P(2.5, 15, 0.25)],
  [/gpt-?5[.-][23](?!\d).*pro/, P(21, 168, 21)],
  [/gpt-?5[.-][23](?!\d)/, P(1.75, 14, 0.175)], // gpt-5.2、gpt-5.3-codex
  [/gpt-?5.*mini|codex-mini/, P(0.25, 2, 0.025)],
  [/gpt-?5.*nano/, P(0.05, 0.4, 0.005)],
  [/gpt-?5.*pro/, P(15, 120, 15)],
  [/chat-latest/, P(5, 30, 0.5)],
  [/gpt-?5/, P(1.25, 10, 0.125)], // gpt-5、gpt-5.1、gpt-5-codex
  [/gpt-?4[.-]1(?!\d).*(mini|nano)/, P(0.4, 1.6, 0.1)],
  [/gpt-?4[.-]1(?!\d)/, P(2, 8, 0.5)],
  [/gpt-?4o.*mini/, P(0.15, 0.6, 0.075)],
  [/gpt-?4o|gpt-?4/, P(2.5, 10, 1.25)],
  [/^o3.*pro/, P(20, 80, 20)],
  [/^o[1345](-|$)/, P(2, 8, 0.5)], // o3；o1、o4-mini 官方页已不列，按 o3 算
  // ---- Google ----
  [/gemini-?4.*(carbon|argon)/, P(4, 20, 0.2)],
  [/gemini-?4.*hydrogen/, P(1.5, 7.5, 0.075)],
  [/gemini-?4.*live/, P(0.75, 4.5, 0.75)],
  [/gemini-?4/, P(3, 15, 0.15)], // gemini-4-neon
  [/gemini-?3[.-][5-9].*flash-?lite/, P(0.3, 2.5, 0.03)],
  [/gemini-?3[.-][5-9].*flash/, P(0.75, 3.75, 0.075)],
  [/gemini-?3.*flash-?lite/, P(0.25, 1.5, 0.025)],
  [/gemini-?3.*flash/, P(0.5, 3, 0.05)],
  [/gemini-?2.*flash-?lite/, P(0.1, 0.4, 0.01)],
  [/gemini.*flash-?lite/, P(0.1, 0.4, 0.01)],
  [/gemini.*flash/, P(0.5, 3, 0.05)], // 2.5 Flash 等老型号，按 3 Flash 算
  [/gemini/, P(2, 12, 0.2)], // 各代 Pro，按 3.1 Pro 算
  // ---- DeepSeek ----
  [/deepseek.*pro/, P(1.32, 3.96, 0.044)],
  [/deepseek/, P(0.3, 1.2, 0.006)], // deepseek-chat、reasoner 等老名字现在由 Flash 接手
  // ---- Moonshot ----
  [/kimi|moonshot|^k2(?!\d)/, P(0.95, 4, 0.19)], // K2 系列与 kimi-for-coding
];

const FREE = { i: 0, o: 0, cr: 0, cw: 0, from: 'free' };

export function normModel(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^.*\//, '') // anthropic/claude-… → claude-…
    .replace(/[\s_]+/g, '-')
    .replace(/[()[\]]/g, '');
}

// 返回 { i, o, cr, cw, id, from }，from：ccswitch 它的默认表 / user 用户本机 CC Switch 的设置 / own 本项目补的 / free 免费；认不出返回 null
export function priceOf(name, prices) {
  const n = normModel(name);
  if (!n) return null;
  if (/(^|[-:])free$/.test(String(name).toLowerCase().trim()) || /(^|-)free$/.test(n)) return { ...FREE, id: n };
  const cat = catalogOf(prices);
  let r = lookupCC(name, cat);
  if (!r) {
    for (const [re, id] of ALIAS) {
      if (!re.test(n)) continue;
      r = cat.exact.get(id) || null;
      break;
    }
  }
  if (r) return { i: r.p.i, o: r.p.o, cr: r.p.cr, cw: r.p.cw, id: r.id, from: r.p.from };
  for (const [re, p] of OWN) if (re.test(n)) return { ...p, id: n };
  return null;
}

// 一个模型的钱（美元）。m：{ in, out, cr, cw, cw1h }，in 是不含缓存的新鲜输入，cw1h 是 cw 里 1 小时档的部分
export function usdOf(m, p) {
  const cw = m.cw || 0;
  const cw1h = Math.min(cw, m.cw1h || 0);
  return ((m.in || 0) * p.i + (m.out || 0) * p.o + (m.cr || 0) * p.cr + (cw - cw1h + cw1h * CW_1H_RATE) * p.cw) / 1e6;
}

// models: [{ name, in, out, cr, cw, cw1h }]；otherTokens 是没有模型名的令牌（也算「不认识」）
// prices：用户本机 CC Switch 的价格覆盖（可不给）
export function costOf(models, otherTokens = 0, prices = null) {
  let usd = 0;
  let priced = 0;
  let unknown = 0;
  let free = 0;
  let unknownTokens = Math.max(0, otherTokens);
  const unknownNames = [];
  const from = { ccswitch: 0, user: 0, own: 0, free: 0 };
  for (const m of models) {
    const tok = (m.in || 0) + (m.out || 0) + (m.cr || 0) + (m.cw || 0);
    if (!tok) continue;
    const p = priceOf(m.name, prices);
    if (!p) {
      unknown++;
      unknownTokens += tok;
      unknownNames.push(m.name);
      continue;
    }
    if (p.from === 'free') free++;
    from[p.from] = (from[p.from] || 0) + 1;
    usd += usdOf(m, p);
    priced += tok;
  }
  return { usd, cny: usd * USD_CNY, priced, unknown, unknownTokens, unknownNames, free, from, userPrices: catalogOf(prices).user > 0 };
}

// ¥ 金额写成好读的样子：不到 1 万写全，到了万就写「1.2 万」
export function yuan(cny) {
  if (cny >= 1e4) return { value: (cny >= 1e5 ? Math.round(cny / 1e4) : Math.round(cny / 1e3) / 10) + ' 万', unit: '元' };
  return { value: Math.round(cny).toLocaleString('en-US'), unit: '元' };
}
