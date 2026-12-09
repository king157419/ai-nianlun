// 自查用：用本机真实记录算每家的估算金额，列出认出与没认出的模型名。
// 只打印金额、令牌数和模型名，不打印任何人说过的话。
// 用法：node tools/cost-check.mjs [年份] [--json] [--builtin 只用内置价格表，不读本机 CC Switch 的价格]
import { scan } from '../src/node/scan.js';
import * as price from '../src/core/price.js';

const args = process.argv.slice(2);
const year = +(args.find((a) => /^\d{4}$/.test(a)) || new Date().getFullYear());
const asJSON = args.includes('--json');

// 价格覆盖（有的话）由 engine 读；这里也走同一条路，保证和页面一致
let opts = {};
if (!args.includes('--builtin')) try {
  const mod = await import('../src/node/prices.js');
  opts = { prices: mod.loadUserPrices() };
} catch {}

const r = await scan({ year });
const out = {};
for (const id of Object.keys(r.shards)) {
  const sh = r.shards[id];
  const models = Object.keys(sh.models).map((k) => ({ name: k, ...sh.models[k] }));
  const tokens = sh.n.in + sh.n.out + sh.n.cr + sh.n.cw;
  const modelTokens = models.reduce((x, m) => x + (m.in || 0) + (m.out || 0) + (m.cr || 0) + (m.cw || 0), 0);
  const c = price.costOf(models, tokens - modelTokens, opts.prices);
  const known = [];
  const unknown = [];
  for (const m of models) {
    const tok = (m.in || 0) + (m.out || 0) + (m.cr || 0) + (m.cw || 0);
    if (!tok) continue;
    (price.priceOf(m.name, opts.prices) ? known : unknown).push(m.name);
  }
  out[id] = { cny: Math.round(c.cny), usd: Math.round(c.usd), known, unknown, unknownTokens: c.unknownTokens };
}
if (asJSON) console.log(JSON.stringify(out));
else for (const id in out) console.log(id.padEnd(12), ('¥' + out[id].cny).padStart(10), '认出', out[id].known.join(', ') || '-', '| 没认出', out[id].unknown.join(', ') || '-', out[id].unknownTokens ? `（无名或不认识的令牌 ${out[id].unknownTokens}）` : '');
