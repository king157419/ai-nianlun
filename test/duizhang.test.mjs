// 对账（nianlun duizhang / check）：造一个假的 CC Switch 库，和 Codex 的样例记录比。
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { checkMain } from '../src/cli/duizhang.js';
import { setLang } from '../src/core/i18n.js';
import { freshInput } from '../src/node/duizhang.js';
import { parseArgs } from '../src/cli/main.js';
import { hasSqlite } from '../src/node/sqlite.js';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'codex', 'home');
const io = { home: HOME, plat: process.platform, env: {}, appData: HOME, localData: HOME, share: HOME, extra: [] };
const skip = !hasSqlite && '这个 Node 没有 node:sqlite';
const SECRET = 'sk-test-SHOULD-NEVER-PRINT';

function fakeDB({ withLogs = true } = {}) {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-ccs-'));
  const file = path.join(dir, 'cc-switch.db');
  const db = new DatabaseSync(file);
  db.exec(`create table proxy_request_logs (request_id text primary key, app_type text, model text, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_creation_tokens integer, total_cost_usd text, created_at integer, input_token_semantics integer default 0, data_source text);
    create table usage_daily_rollups (date text, app_type text, provider_id text, model text, request_count integer, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_creation_tokens integer, total_cost_usd text, input_token_semantics integer default 0);
    create table providers (id text, api_key text);`);
  db.prepare('insert into providers values (?, ?)').run('p1', SECRET);
  const roll = db.prepare('insert into usage_daily_rollups values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  // 和样例记录一致的两天（新输入已经拆好：语义 2）
  roll.run('2026-05-01', 'codex', '_codex_session', 'gpt-5.5', 3, 1800, 280, 1200, 0, '0.01', 2);
  roll.run('2026-05-01', 'codex', '_codex_session', 'gpt-5.4-mini', 1, 300, 30, 0, 0, '0', 2);
  roll.run('2026-05-02', 'codex', '_codex_session', 'gpt-5.3-codex', 1, 500, 50, 0, 0, '0', 2);
  // 磁盘上已经没有的一天
  roll.run('2026-04-20', 'codex', '_codex_session', 'gpt-5.5', 10, 90000, 9000, 900000, 0, '1.5', 2);
  // 去年的
  roll.run('2025-12-30', 'codex', '_codex_session', 'gpt-5.5', 2, 100, 10, 1000, 0, '0', 2);
  if (withLogs) {
    // 逐条记录：input 含缓存读（语义 1），05-03 那天两条
    const log = db.prepare('insert into proxy_request_logs values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const t = (iso) => Math.floor(Date.parse(iso) / 1000);
    log.run('a', 'codex', 'gpt-5.5', 500, 40, 300, 0, '0.001', t('2026-05-03T05:00:03Z'), 1, 'codex_session');
    log.run('b', 'codex', 'gpt-5.5', 1000, 50, 700, 0, '0.001', t('2026-05-03T05:00:05Z'), 1, 'codex_session');
    log.run('c', 'codex', 'gpt-5.5', 100, 1, 0, 0, '0', t('2026-05-02T00:30:00Z'), 1, 'codex_session'); // 逐条记录的第一天：只剩半天，不进「完整的日子」
    log.run('d', 'codex', 'gpt-5.5', 100, 1, 0, 0, '0', t('2026-05-04T23:00:00Z'), 1, 'codex_session'); // 最后一天：还没同步完
  }
  db.close();
  return file;
}

async function run(o) {
  let out = '';
  const code = await checkMain({ year: 2026, zone: 'UTC', prices: false, ...o }, { io, write: (s) => (out += s), note() {} });
  return { code, out };
}

test('新输入照 CC Switch 的 fresh_input_sql 算', () => {
  assert.strictEqual(freshInput('codex', 1, 1000, 700, 100), 200);
  assert.strictEqual(freshInput('codex', 0, 1000, 700, 100), 300);
  assert.strictEqual(freshInput('codex', 2, 1000, 700, 100), 1000);
  assert.strictEqual(freshInput('claude', 0, 1000, 700, 100), 1000); // Claude 的 input 本来就不含缓存
  assert.strictEqual(freshInput('codex', 1, 500, 700, 0), 500); // 缓存比输入还多：数据不对，原样留着
});

test('命令名：duizhang / check / 对账，--db 指定库', () => {
  assert.strictEqual(parseArgs(['duizhang']).cmd, 'check');
  assert.strictEqual(parseArgs(['check']).cmd, 'check');
  assert.strictEqual(parseArgs(['对账', '--db', 'x.db']).db, path.resolve('x.db'));
});

test('对账：按模型并排、只比完整的日子、说清差在哪；不带密钥和路径', { skip }, async () => {
  setLang('zh');
  const db = fakeDB();
  const { code, out } = await run({ db });
  assert.strictEqual(code, 0);
  assert.match(out, /对账：AI 年轮 vs CC Switch（2026 年/);
  assert.match(out, /== Codex ==/);
  assert.match(out, /两边都只算到 05-03/);
  assert.match(out, /只比两边都有完整逐条记录的 1 天（05-03 到 05-03）/);
  assert.match(out, /四种 token 都在 1% 以内/);
  assert.match(out, /有 1 天 CC Switch 记的比年轮多.*其中 1 天年轮一条都没有/); // 04-20
  assert.match(out, /2026 年以前的/);
  assert.match(out, /恢复或分叉出来的会话/);
  assert.ok(!out.includes(SECRET), '别的表一个字都不能出现');
  assert.ok(!out.includes(os.homedir()) && !out.includes(HOME) && !out.includes(db), '不带路径');
  assert.ok(!/demo|proj/.test(out), '不带项目名');
  fs.rmSync(path.dirname(db), { recursive: true, force: true });
});

test('英文界面也有', { skip }, async () => {
  setLang('en');
  const db = fakeDB({ withLogs: false });
  const { out } = await run({ db });
  assert.match(out, /Check: AI Rings vs CC Switch \(2026/);
  assert.match(out, /no per-request records/);
  assert.ok(!/[一-鿿]/.test(out.replace(/== .* ==/g, '')), '英文版不夹中文');
  setLang('zh');
  fs.rmSync(path.dirname(db), { recursive: true, force: true });
});

test('找不到 CC Switch：直说，并提示怎么装、怎么手动比', async () => {
  setLang('zh');
  const { code, out } = await run({ db: path.join(os.tmpdir(), 'no-such-dir-nianlun', 'cc-switch.db') });
  assert.strictEqual(code, 1);
  assert.match(out, /没找到 CC Switch 的数据库/);
  assert.match(out, /github\.com\/farion1231\/cc-switch/);
  assert.match(out, /--json/);
});
