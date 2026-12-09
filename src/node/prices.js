// 读用户电脑上 CC Switch 的价格设置（~/.cc-switch/model-pricing.json），作为内置价格表的覆盖。
//
// 这个文件是 CC Switch 自己写的「用户改过的价格 + 从 models.dev 同步来的价格 + 删掉的模型」，结构：
//   { version, modelsDevSync: {...}, models: [{ modelId, displayName, inputCostPerMillion, outputCostPerMillion,
//     cacheReadCostPerMillion, cacheCreationCostPerMillion }], deletedModelIds: [...] }
// 只取 models 里的模型名和四个价格、deletedModelIds；别的字段一概不看。
// 同目录的 settings.json、*_accounts.json、backups、logs 里有密钥，绝不打开；cc-switch.db 里也有，
// 只有对账（src/node/duizhang.js）会读它，而且只读两张用量表、读副本。
// 文件不存在、读不了、格式不对、版本比我们认识的新：都安静地返回 null，用内置表。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FILE = 'model-pricing.json';
const MAX_BYTES = 5 * 1024 * 1024;
const SUPPORTED_VERSION = 1; // CC Switch 遇到更新的版本号也拒读

function price(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== 'string' || !/^\s*\d+(\.\d+)?\s*$/.test(v)) return null;
  return Number(v);
}

export function userPricesFile(home = os.homedir()) {
  return path.join(home, '.cc-switch', FILE);
}

// 返回 { models: [{ id, i, o, cr, cw }], deleted: [id] } 或 null
export function loadUserPrices({ home = os.homedir(), file } = {}) {
  try {
    const f = file || userPricesFile(home);
    const st = fs.statSync(f);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    if (j.version != null && !(typeof j.version === 'number' && j.version <= SUPPORTED_VERSION)) return null;
    const models = [];
    for (const m of Array.isArray(j.models) ? j.models : []) {
      if (!m || typeof m !== 'object' || typeof m.modelId !== 'string' || !m.modelId.trim()) continue;
      const i = price(m.inputCostPerMillion);
      const o = price(m.outputCostPerMillion);
      const cr = price(m.cacheReadCostPerMillion);
      const cw = price(m.cacheCreationCostPerMillion);
      if (i == null || o == null || cr == null || cw == null) continue;
      models.push({ id: m.modelId.trim().slice(0, 120), i, o, cr, cw });
    }
    const deleted = (Array.isArray(j.deletedModelIds) ? j.deletedModelIds : []).filter((d) => typeof d === 'string' && d.trim()).map((d) => d.trim().slice(0, 120));
    if (!models.length && !deleted.length) return null;
    return { models, deleted };
  } catch {
    return null;
  }
}
