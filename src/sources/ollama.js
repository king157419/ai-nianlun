// Ollama 桌面版（2025 年起带聊天窗口的新版图形应用）
// 只读桌面版自己的聊天库；在命令行里 `ollama run` 聊天不留对话记录，读不到，也就不算。
// 记录位置（依据官方仓库 ollama/ollama 的 internal/onboarding/app_state.go 里的 AppDatabasePath，2026-12-08 核对）：
//   Windows：%LOCALAPPDATA%\Ollama\db.sqlite（本机已验证存在，表结构一致，但里面还没有对话）
//   苹果：~/Library/Application Support/Ollama/db.sqlite（照源码写，未验证）
//   Linux：源码里没有桌面版的库（AppDatabasePath 返回空），不找。
//   顺带看一眼 %APPDATA%\Ollama\db.sqlite（源码里没有这个位置，有就读）。
// 表（app/store/database.go、schema.sql）：
//   chats(id, title, created_at, browser_state)
//   messages(id, chat_id, role, content, thinking, stream, model_name, model_cloud, model_ollama_host,
//            created_at, updated_at, thinking_time_start, thinking_time_end, tool_result)
//   tool_calls(id, message_id, type, function_name, function_arguments, function_result)
//   另有 attachments（附件原文）、settings、users（账号名字、邮箱）——**一律不查**，只碰上面三张表，
//   而且只取统计要用的列（不取 browser_state、thinking 原文、工具参数和结果）。
// 时间：写库用的是 mattn/go-sqlite3，Go 的 time.Time 按 "2006-01-02 15:04:05.999999999-07:00" 写成带时区偏移的字符串
//   （time.Now() 是本地时间）；列的默认值 CURRENT_TIMESTAMP 是不带时区的 UTC "YYYY-MM-DD HH:MM:SS"。
//   两种都认，不带时区的一律当 UTC（Date.parse 会当成本地时间，所以自己解析）。
// 坑：
//   1. 没有令牌数：回复的令牌一律记 0（本地模型也谈不上 API 价钱），只算消息、会话、模型、时间。
//   2. 模型还没下载好或请求失败时，会先写一条内容为空的 assistant 占位，不算回复。
//   3. role=tool 是工具结果，不是人说的话；工具调用（网页搜索、抓网页、browser.*）挂在 assistant 消息上。
//   4. 没有工作目录的概念，cwd 留空。

import path from 'node:path';
import { cleanModel } from '../core/util.js';
import { exists, statOf } from '../node/io.js';
import { withDB } from '../node/sqlite.js';

// 带或不带时区偏移的 SQLite 时间字符串 → 毫秒；不带时区的当 UTC
export function sqlTime(v) {
  if (v == null) return NaN;
  if (typeof v === 'number' || typeof v === 'bigint') {
    const n = Number(v);
    if (n > 1e14) return Math.floor(n / 1000);
    if (n > 1e11) return n;
    if (n > 1e8) return n * 1000;
    return NaN;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(String(v).trim());
  if (!m) return NaN;
  const ms = m[7] ? Math.floor(Number(('0.' + m[7]).slice(0, 5)) * 1000) : 0;
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0), ms);
  const z = m[8];
  if (z && z.toUpperCase() !== 'Z') {
    const sign = z[0] === '-' ? -1 : 1;
    const d = z.slice(1).replace(':', '');
    t -= sign * (+d.slice(0, 2) * 60 + +d.slice(2, 4)) * 60000;
  }
  return Number.isNaN(t) ? NaN : t;
}

function actOf(name) {
  const n = String(name || '').toLowerCase();
  if (/search|fetch|webpage|crawl|^browser\./.test(n)) return 'web';
  if (n.includes('__') || n.startsWith('mcp')) return 'mcp';
  return 'other';
}

function load(db) {
  if (!db.has('chats') || !db.has('messages')) return { chats: [], msgs: [], tools: [] };
  const safe = (sql) => {
    try {
      return db.all(sql);
    } catch {
      return [];
    }
  };
  const cols = new Set(safe('PRAGMA table_info(messages)').map((c) => c.name));
  const thinking = cols.has('thinking') ? 'length(thinking)' : '0';
  const model = cols.has('model_name') ? 'model_name' : "''";
  const chats = safe('select id, title, created_at from chats');
  // 只有人说的话取原文；回复只要字数
  const msgs = safe(
    `select id, chat_id, role, case when role = 'user' then content else '' end as text, length(content) as clen, ${thinking} as tlen, ${model} as model, created_at from messages order by chat_id, id`
  );
  const tools = db.has('tool_calls') ? safe('select message_id, function_name from tool_calls order by id') : [];
  return { chats, msgs, tools };
}

export default {
  id: 'ollama',
  name: 'Ollama',
  full: 'Ollama 桌面版',

  find(io) {
    const out = [];
    const seen = new Set();
    const cands = [];
    if (io.plat !== 'win32' && io.plat !== 'darwin') return out; // 官方源码里只有 Windows 和苹果有桌面版的库
    cands.push(path.join(io.localData, 'Ollama', 'db.sqlite'));
    cands.push(path.join(io.appData, 'Ollama', 'db.sqlite'));
    for (const p of cands) {
      const k = path.resolve(p).toLowerCase();
      if (seen.has(k) || !exists(p)) continue;
      seen.add(k);
      const s = statOf(p);
      if (s && !s.dir) out.push(s);
    }
    return out;
  },

  parse(file, ctx) {
    ctx.bytes(file.size || 0);
    const data = withDB(file.path, load);
    if (!data) {
      ctx.bad();
      return;
    }
    const emit = ctx.emit;
    const toolsOf = new Map();
    for (const r of data.tools) {
      const name = typeof r.function_name === 'string' ? r.function_name.trim() : '';
      if (!name) continue;
      const k = String(r.message_id);
      let arr = toolsOf.get(k);
      if (!arr) toolsOf.set(k, (arr = []));
      arr.push(name);
    }
    const lastT = new Map();
    for (const r of data.msgs) {
      const sid = r.chat_id == null ? '' : String(r.chat_id);
      if (!sid) continue;
      const t = sqlTime(r.created_at);
      if (!(t > 1e12)) {
        ctx.bad();
        continue;
      }
      const role = String(r.role || '');
      if (role === 'user') {
        const text = typeof r.text === 'string' ? r.text.trim() : '';
        emit({ k: 'u', sid, t, text, cwd: '' });
        if ((lastT.get(sid) || 0) < t) lastT.set(sid, t);
        continue;
      }
      if (role !== 'assistant') continue; // tool（工具结果）、system
      const names = toolsOf.get(String(r.id)) || [];
      const chars = Number(r.clen) || 0;
      if (!chars && !names.length && !(Number(r.tlen) > 0)) continue; // 空的占位
      for (const name of names) emit({ k: 't', sid, t, cwd: '', name: name.slice(0, 60), act: actOf(name) });
      emit({ k: 'a', sid, t, cwd: '', model: cleanModel(typeof r.model === 'string' ? r.model : ''), in: 0, out: 0, cr: 0, cw: 0, chars });
      if ((lastT.get(sid) || 0) < t) lastT.set(sid, t);
    }
    for (const c of data.chats) {
      const sid = c.id == null ? '' : String(c.id);
      const title = typeof c.title === 'string' ? c.title.trim() : '';
      if (sid && title && lastT.get(sid)) emit({ k: 's', sid, t: lastT.get(sid), title, cwd: '' });
    }
  },
};
