// Antigravity（谷歌的智能体编程工具：图形版 + 命令行 agy）
// 记录位置（详见内部调查笔记）：
//   ~/.gemini/antigravity/      图形版（内部代号 agyhub）
//   ~/.gemini/antigravity-cli/  命令行 agy（内部代号 jetski / jetbox）
//   其下 conversations/<会话ID>.db       每个会话一个 SQLite，表 steps / gen_metadata 里是无 schema 的明文 protobuf
//        conversations/<会话ID>.pb       旧版会话，加密不可读，只能记「有一次会话」和文件时间
//        brain/<会话ID>/.system_generated/logs/transcript_full.jsonl   明文逐步记录（有的会话缺、有的被截断）
//        conversation_summaries.db       会话摘要索引（两个目录的摘要互相重复，按会话 ID 去重）
// 苹果、Linux 同样在 ~/.gemini/antigravity*/（未验证）。
// ~/.gemini/antigravity-ide、antigravity-backup 是整体备份副本，不扫。
//
// 读法（每个会话 ID 只算一次，按下面的先后取第一个读得出东西的）：
//   1. 会话库 steps 表：step_type 14 = 人的输入，15 = 模型一次回复（metadata.9 是这次调用的用量，
//      和 gen_metadata 的 1.4 逐条一致；本机全量对过账）。15 步的 payload.20.7 是工具调用。
//      模型名按响应 ID（metadata.9.11 ↔ gen_metadata 1.4.11）从 gen_metadata 的展示名取。
//   2. transcript_full.jsonl：库读不出时才用。实测 15 个会话的明文转录比库少了调用（最多少 99%），所以不优先。
//   3. 旧版 .pb：一个空文本的 u 加一个 a，时间用文件创建/修改时间。
//   4. 只在摘要库里出现、别处都没有的会话：同样一个 u 加一个 a，时间用摘要的最后修改时间。
// 子代理派生的会话（会话库 trajectory_metadata_blob 字段 5 = 父会话 ID；摘要里 nesting_depth>0）标 sub:true，不发 u。
// 字段号全是推断的（没有官方 schema），1.4.9 / 1.4.10 含义没验证，不用。CHECKPOINT（step 23）里的用量是压缩上下文的调用，
// 第三方对账口径不含它，这里也不算。
//
// 读库不抄副本：库旁没有 -wal / -journal（说明没在写）时，用 SQLite 的 immutable=1 只读打开——不加锁、不建任何文件、
// 不会改动原库；有的话退回 withDB（先抄副本）。

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { cleanModel, countLines } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, statOf } from '../node/io.js';
import { eachLine } from '../node/lines.js';
import { withDB, hasSqlite } from '../node/sqlite.js';
import { decode, first, all, get, str, num } from '../node/protobuf.js';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = createRequire(import.meta.url)('node:sqlite'));
} catch {
  DatabaseSync = null;
}

// 只读打开一个 SQLite。没在写的库直接 immutable 打开（不锁、不建文件），否则抄副本。
export function withDBReadOnly(file, fn) {
  if (!hasSqlite) return undefined;
  const busy = exists(file + '-wal') || exists(file + '-journal');
  if (busy) return withDB(file, fn);
  let raw = null;
  try {
    const u = pathToFileURL(file);
    u.search = '?mode=ro&immutable=1';
    raw = new DatabaseSync(u, { readOnly: true });
    const db = {
      all: (sql, ...p) => raw.prepare(sql).all(...p),
      each(sql, params, onRow) {
        for (const row of raw.prepare(sql).iterate(...(params || []))) onRow(row);
      },
      has: (t) => raw.prepare("select 1 from sqlite_master where type='table' and name=?").all(t).length > 0,
    };
    return fn(db);
  } catch {
    return undefined;
  } finally {
    try {
      if (raw) raw.close();
    } catch {}
  }
}

// 命令行 agy 的无界面调用（`agy -p "…"`）多半是脚本或别的智能体在批量派活：本机 549 条命令行输入里
// 只有 1 条出现在交互历史 history.jsonl 里，其余提示词中位长度六千多字、八成和别的会话前后 30 秒内同时开始。
// 为 true 时，这类会话照算令牌和动手，但当成「派生会话」（sub:true），不算会话数、不算人说的话。
const HEADLESS_AS_SUB = true;
const HIST_WIN = 15 * 1000; // 交互历史和会话里的输入时间相差多少以内算同一句

// ---------- 小工具 ----------

// {1: 秒, 2: 纳秒} → 毫秒
function tsOf(buf) {
  if (!buf || typeof buf === 'number') return 0;
  const m = decode(buf);
  const s = num(first(m, 1));
  if (!s) return 0;
  return toMs(s) + Math.floor(num(first(m, 2)) / 1e6);
}

// file:///d%3A/work/x → D:/work/x
function uriToPath(u) {
  if (!u || !u.startsWith('file://')) return u || '';
  let p = u.slice(7);
  try {
    p = decodeURIComponent(p);
  } catch {}
  if (/^\/[a-zA-Z]:/.test(p)) p = p[1].toUpperCase() + p.slice(2);
  return p.replace(/\/+$/, '');
}

function summaryTime(s) {
  if (!s || typeof s !== 'string' || s.startsWith('0001')) return 0;
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d:?\d\d)?/.exec(s);
  if (!m) return 0;
  const frac = m[3] ? m[3].slice(0, 4) : '';
  return toMs(m[1] + 'T' + m[2] + frac + (m[4] || 'Z'));
}

// 「Gemini 4 Neon (XHigh)」→ gemini-4-neon-xhigh；转录里的 gemini-4-hydrogen-tiered-high、claude-opus-5-5-high 也收拾成同一种写法
export function modelName(s) {
  if (!s || typeof s !== 'string') return '';
  s = s.trim();
  if (!s || /placeholder/i.test(s)) return '';
  let m;
  if (/[A-Z ]/.test(s)) {
    m = s
      .toLowerCase()
      .replace(/\(([^)]*)\)/g, ' $1')
      .trim()
      .replace(/\s+/g, '-');
  } else {
    m = s.toLowerCase().replace('-tiered-', '-');
    m = m.replace(/^(claude-[a-z]+)-(\d+)-(\d+)(?=-|$)/, '$1-$2.$3');
    m = m.replace(/^gemini-pro-orchestrator$/, 'orchestrator');
    m = m.replace(/-n-(?=[a-z]+$)/, '-');
  }
  return cleanModel(m);
}

function actOf(name) {
  switch (name) {
    case 'read_file':
    case 'view_file':
    case 'view_file_outline':
    case 'view_code_item':
      return 'read';
    case 'edit_file':
    case 'replace_file_content':
    case 'multi_replace_file_content':
      return 'edit';
    case 'write_file':
    case 'write_to_file':
      return 'write';
    case 'run_command':
    case 'send_command_input':
      return 'run';
    case 'list_dir':
    case 'grep_search':
    case 'find_by_name':
    case 'codebase_search':
    case 'search_marketplace':
      return 'search';
    case 'search_web':
    case 'read_url_content':
      return 'web';
    case 'webview_browser':
      return 'browser';
    case 'invoke_subagent':
    case 'manage_subagents':
    case 'send_message':
    case 'read_board':
    case 'post_message':
    case 'swarm':
    case 'swarm_wait':
      return 'agent';
    case 'update_focus':
    case 'update_steps':
    case 'manage_task':
    case 'enter_plan_mode':
    case 'exit_plan_mode':
      return 'plan';
    case 'generate_image':
      return 'image';
  }
  if (/^mcp[_:]/.test(name)) return 'mcp';
  if (/^browser_/.test(name)) return 'browser';
  return 'other';
}

function toolEvent(name, args, base) {
  const ev = { k: 't', ...base, name, act: actOf(name) };
  const a = args && typeof args === 'object' ? args : {};
  const p = a.Path || a.path || a.TargetFile || a.AbsolutePath || a.file_path;
  switch (ev.act) {
    case 'edit':
      if (p) ev.file = String(p);
      ev.edit = 1;
      if (Array.isArray(a.Edits)) {
        ev.add = 0;
        ev.del = 0;
        for (const e of a.Edits) {
          if (!e) continue;
          ev.add += countLines(e.Replacement || e.ReplacementContent);
          ev.del += countLines(e.Target || e.TargetContent);
        }
      } else {
        ev.add = countLines(a.Replacement || a.ReplacementContent);
        ev.del = countLines(a.Target || a.TargetContent);
      }
      break;
    case 'write':
      if (p) ev.file = String(p);
      ev.edit = 1;
      ev.add = countLines(a.Content || a.CodeContent);
      break;
    case 'run': {
      const c = a.CommandLine || a.command;
      if (typeof c === 'string') ev.cmd = c.slice(0, 80);
      break;
    }
  }
  return ev;
}

function parseArgs(s) {
  if (!s) return {};
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

// ---------- 1. 会话库 ----------

// 读一个会话库，事件交给 emit。返回发出的事件数；读不了返回 0。
function readDb(file, entry, emit) {
  let n = 0;
  const res = withDBReadOnly(file, (db) => {
    if (!db.has('steps')) return 0;
    // 会话级：工作区、父会话、创建时间
    let cwd = entry.cwd || '';
    let parent = '';
    let t0 = 0;
    if (db.has('trajectory_metadata_blob')) {
      for (const r of db.all('select data from trajectory_metadata_blob')) {
        const m = r.data && decode(r.data);
        if (!m) continue;
        const ws = str(first(m, 7)) || str(get(m, 1, 1));
        if (ws && !cwd) cwd = uriToPath(ws);
        const pa = str(first(m, 5));
        if (pa) parent = pa;
        t0 = t0 || tsOf(first(m, 2));
      }
    }
    let sub = !!parent || !!entry.sub;
    // 命令行会话：输入对不上交互历史的，是 `agy -p` 被脚本或别的智能体调用，不算人说的话（见 HEADLESS_AS_SUB）
    if (!sub && HEADLESS_AS_SUB && Array.isArray(entry.hist)) {
      const times = [];
      for (const r of db.all('select metadata from steps where step_type = 14')) {
        const t = r.metadata && tsOf(first(decode(r.metadata) || {}, 1));
        if (t) times.push(t);
      }
      if (times.length && !times.some((t) => entry.hist.some((h) => Math.abs(h - t) <= HIST_WIN))) sub = true;
    }
    const sid = parent || entry.id;
    // 响应 ID → 模型展示名
    const models = new Map();
    let common = '';
    if (db.has('gen_metadata')) {
      const cnt = new Map();
      for (const r of db.all('select data from gen_metadata')) {
        const top = r.data && decode(r.data);
        const g = top && first(top, 1);
        const m = g && typeof g !== 'number' ? decode(g) : null;
        if (!m) continue;
        const name = modelName(str(first(m, 21)) || str(first(m, 19)));
        if (!name) continue;
        const rid = str(get(m, 4, 11));
        if (rid) models.set(rid, name);
        cnt.set(name, (cnt.get(name) || 0) + 1);
      }
      let best = 0;
      for (const [k, v] of cnt) if (v > best) (best = v), (common = k);
    }
    let lastT = t0 || entry.btime || 0;
    let lastModel = '';
    const base = { sid, cwd };
    if (sub) base.sub = true;
    db.each('select step_type, metadata, case when step_type in (14, 15) then step_payload end as p from steps order by idx', [], (r) => {
      const type = r.step_type;
      if (type !== 14 && type !== 15) return;
      const md = r.metadata ? decode(r.metadata) : null;
      const t = (md && tsOf(first(md, 1))) || lastT;
      if (!t) return;
      lastT = t;
      const pl = r.p ? decode(r.p) : null;
      if (type === 14) {
        if (sub) return;
        const u = pl && first(pl, 19) !== undefined ? decode(first(pl, 19)) : null;
        let text = u ? str(first(u, 2)) : '';
        if (!text && u) {
          // 有的版本没有原文字段，只有分段的 19.3.*.1
          for (const part of all(u, 3)) {
            if (typeof part === 'number') continue;
            const pm = decode(part);
            const s = pm && first(pm, 1);
            if (s !== undefined && typeof s !== 'number') text += str(s);
          }
        }
        emit({ k: 'u', sid, t, text: text.trim(), cwd });
        n++;
        return;
      }
      // 15：模型一次回复
      const use = md && first(md, 9) !== undefined ? decode(first(md, 9)) : null;
      const resp = pl && first(pl, 20) !== undefined ? decode(first(pl, 20)) : null;
      const content = resp ? str(first(resp, 1)) : '';
      if (resp) {
        for (const c of all(resp, 7)) {
          if (typeof c === 'number') continue;
          const tc = decode(c);
          const name = tc && str(first(tc, 2));
          if (!name) continue;
          emit(toolEvent(name, parseArgs(str(first(tc, 3))), { ...base, t }));
          n++;
        }
      }
      if (!use && !content) return; // 失败、取消的调用，没有用量也没有正文
      const rid = use ? str(first(use, 11)) : '';
      const model = (rid && models.get(rid)) || lastModel || common;
      if (model) lastModel = model;
      emit({
        k: 'a',
        ...base,
        t,
        model,
        in: use ? num(first(use, 2)) : 0,
        out: use ? num(first(use, 3)) : 0,
        cr: use ? num(first(use, 5)) : 0,
        cw: 0,
        chars: content.length,
      });
      n++;
    });
    return n;
  });
  return res || 0;
}

// ---------- 2. 明文转录 ----------

const REQ = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/;

function readTranscript(file, entry, emit, ctx) {
  const rows = [];
  eachLine(file, (line) => {
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      if (line.trim()) ctx.bad();
      return;
    }
    if (o && (o.type === 'USER_INPUT' || o.type === 'PLANNER_RESPONSE' || o.type === 'LIST_DIRECTORY' || o.type === 'CODE_ACTION')) rows.push(o);
  });
  let sub = !!entry.sub;
  if (!sub && HEADLESS_AS_SUB && Array.isArray(entry.hist)) {
    const times = rows.filter((o) => o.type === 'USER_INPUT').map((o) => toMs(o.created_at)).filter(Boolean);
    if (times.length && !times.some((t) => entry.hist.some((h) => Math.abs(h - t) <= HIST_WIN))) sub = true;
  }
  const sid = entry.parent || entry.id;
  const cwd = entry.cwd || '';
  const base = { sid, cwd };
  if (sub) base.sub = true;
  let n = 0;
  for (const o of rows) {
    const t = toMs(o.created_at);
    if (!t) continue;
    if (o.type === 'LIST_DIRECTORY' || o.type === 'CODE_ACTION') {
      // 2026 年年中旧版才有的专名步骤：本身就是一次动手
      emit(toolEvent(o.type === 'LIST_DIRECTORY' ? 'list_dir' : 'code_action', {}, { ...base, t }));
      n++;
      continue;
    }
    if (o.type === 'USER_INPUT') {
      if (sub || (o.source && o.source !== 'USER_EXPLICIT')) continue;
      const c = typeof o.content === 'string' ? o.content : '';
      const m = REQ.exec(c);
      emit({ k: 'u', sid, t, text: (m ? m[1] : c.replace(/<[A-Z_]+>[\s\S]*?<\/[A-Z_]+>/g, '')).trim(), cwd });
      n++;
      continue;
    }
    // PLANNER_RESPONSE
    let tools = 0;
    if (Array.isArray(o.tool_calls)) {
      for (const tc of o.tool_calls) {
        if (!tc || !tc.name) continue;
        emit(toolEvent(tc.name, tc.args, { ...base, t }));
        tools++;
        n++;
      }
    }
    const content = typeof o.content === 'string' ? o.content : '';
    if (o.input_tokens == null && o.output_tokens == null && !content && !tools) continue;
    emit({ k: 'a', ...base, t, model: modelName(o.model), in: o.input_tokens || 0, out: o.output_tokens || 0, cr: o.cache_read_tokens || 0, cw: 0, chars: content.length });
    n++;
  }
  return n;
}

// ---------- 3/4. 只知道「有过一次会话」 ----------

function placeholder(entry, t0, t1, emit) {
  if (!t0 && !t1) return 0;
  t0 = t0 || t1;
  t1 = t1 || t0;
  if (t1 < t0) [t0, t1] = [t1, t0];
  const sid = entry.sub ? entry.parent || entry.id : entry.id;
  const base = { sid, cwd: entry.cwd || '' };
  if (entry.sub) base.sub = true;
  else emit({ k: 'u', ...base, t: t0, text: '' });
  emit({ k: 'a', ...base, t: t1, model: '', in: 0, out: 0, cr: 0, cw: 0, chars: 0 });
  return 1;
}

// ---------- 找文件 ----------

function rootsOf(io) {
  const roots = [];
  const base = path.join(io.home, '.gemini');
  roots.push(path.join(base, 'antigravity'), path.join(base, 'antigravity-cli'));
  return roots.filter(exists);
}

// 命令行的交互输入历史：只记在终端界面里亲手打的话；`agy -p` 无界面调用不记。返回时间戳数组，没有文件返回 null。
function readHistory(file) {
  if (!exists(file)) return null;
  const ts = [];
  eachLine(file, (line) => {
    try {
      const t = toMs(JSON.parse(line).timestamp);
      if (t) ts.push(t);
    } catch {}
  });
  return ts;
}

function readSummaries(file, into) {
  withDBReadOnly(file, (db) => {
    if (!db.has('conversation_summaries')) return;
    db.each('select conversation_id as id, title, step_count as n, last_modified_time as lm, workspace_uris as ws, agent_name as agent, parent_conversation_id as parent, nesting_depth as depth from conversation_summaries', [], (r) => {
      if (!r.id || into.has(r.id)) return;
      let cwd = '';
      try {
        const ws = JSON.parse(r.ws || '[]');
        if (Array.isArray(ws) && ws[0]) cwd = uriToPath(String(ws[0]));
      } catch {}
      into.set(r.id, {
        title: r.title || '',
        n: Number(r.n) || 0,
        t: summaryTime(r.lm),
        cwd,
        sub: !!(r.parent || Number(r.depth) > 0 || r.agent),
        parent: r.parent || '',
      });
    });
  });
}

export default {
  id: 'antigravity',
  name: 'Antigravity',
  full: 'Google Antigravity',

  find(io) {
    const byId = new Map(); // 会话 ID → { db, tr, pb }
    const sums = new Map();
    const take = (id, kind, st) => {
      let e = byId.get(id);
      if (!e) byId.set(id, (e = {}));
      if (!e[kind]) {
        e[kind] = st; // 先到的目录（图形版）为准
        if (!e.root) e.root = curRoot;
      }
    };
    const hists = new Map(); // 命令行目录 → 交互输入历史的时间戳
    let curRoot = '';
    for (const root of rootsOf(io)) {
      curRoot = root;
      if (path.basename(root) === 'antigravity-cli') hists.set(root, readHistory(path.join(root, 'history.jsonl')));
      const conv = path.join(root, 'conversations');
      let names = [];
      try {
        names = fs.readdirSync(conv);
      } catch {}
      for (const name of names) {
        const m = /^(.+)\.(db|pb)$/.exec(name);
        if (!m) continue;
        const st = statOf(path.join(conv, name));
        if (st && !st.dir) take(m[1], m[2], st);
      }
      const brain = path.join(root, 'brain');
      let ids = [];
      try {
        ids = fs.readdirSync(brain);
      } catch {}
      for (const id of ids) {
        const st = statOf(path.join(brain, id, '.system_generated', 'logs', 'transcript_full.jsonl'));
        if (st && !st.dir) take(id, 'tr', st);
      }
      const sdb = path.join(root, 'conversation_summaries.db');
      if (exists(sdb)) readSummaries(sdb, sums);
    }
    const files = [];
    for (const [id, e] of byId) {
      const parts = [e.db, e.tr, e.pb].filter(Boolean);
      const s = sums.get(id) || {};
      files.push({
        path: parts[0].path,
        size: parts.reduce((a, p) => a + p.size, 0),
        mtime: Math.max(...parts.map((p) => p.mtime)),
        btime: Math.min(...parts.map((p) => p.btime)),
        id,
        db: e.db ? e.db.path : '',
        tr: e.tr ? e.tr.path : '',
        pb: e.pb ? { path: e.pb.path, btime: e.pb.btime, mtime: e.pb.mtime } : null,
        cwd: s.cwd || '',
        sub: !!s.sub,
        parent: s.parent || '',
        title: s.title || '',
        hist: hists.has(e.root) ? hists.get(e.root) : undefined, // 只有命令行会话带：交互历史时间戳（null = 没有历史文件）
      });
    }
    // 只在摘要里留下名字的会话（库和转录都已被清掉）
    for (const [id, s] of sums) {
      if (byId.has(id) || !s.n || !s.t) continue;
      files.push({ path: 'summary:' + id, size: 0, mtime: s.t, btime: s.t, id, onlySummary: true, cwd: s.cwd, sub: s.sub, parent: s.parent, title: s.title, t: s.t });
    }
    return files;
  },

  parse(file, ctx) {
    const emit = ctx.emit;
    let n = 0;
    let firstT = 0;
    let lastT = 0;
    const track = (ev) => {
      if (!firstT || ev.t < firstT) firstT = ev.t;
      if (ev.t > lastT) lastT = ev.t;
      emit(ev);
    };
    if (file.onlySummary) n = placeholder(file, file.t, file.t, track);
    if (!n && file.db) n = readDb(file.db, file, track);
    if (!n && file.tr) n = readTranscript(file.tr, file, track, ctx);
    // 创建时间晚于修改时间（文件被抄过、解压过）就不可信，只用修改时间
    if (!n && file.pb) n = placeholder(file, file.pb.btime && file.pb.btime <= file.pb.mtime ? file.pb.btime : file.pb.mtime, file.pb.mtime, track);
    if (n && file.title && !file.sub && lastT) emit({ k: 's', sid: file.id, t: lastT, title: file.title });
    ctx.bytes(file.size || 0);
  },
};
