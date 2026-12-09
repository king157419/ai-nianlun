// OpenClaw（开源个人智能体，原名 Clawdbot / Moltbot / Moldbot；在微信、Telegram、飞书等聊天软件里和它说话）
//
// 本机没装，下面照公开资料写，路径「未验证」。依据（2026-12-04 核对）：
//   - 官方文档 https://docs.openclaw.ai/reference/session-management-compaction/store.md （高）：
//     新版每个智能体一个 SQLite：~/.openclaw/agents/<agentId>/agent/openclaw-agent.sqlite，
//     会话行和转录都在里面；旧版 ~/.openclaw/agents/<agentId>/sessions/*.jsonl + sessions.json 只是迁移输入。
//   - 官方文档 .../session-management-compaction/schema （高）：sessionKey 的写法
//     agent:<agentId>:main、agent:<agentId>:<channel>:group:<id>、…:channel:<id>、cron:<job.id>、hook:<uuid>；
//     SessionEntry 字段（sessionId、chatType、displayName、label、subject、groupChannel…）；
//     会话行存在 session_nodes.entry_json 里（文档只顺带提到这个表和列，其他列名没写）；
//     转录改写会重新追加消息并带 supersedesEntryId（指向被替换的那条）→ 这类是重复，跳过。
//   - 官方文档 https://docs.openclaw.ai/help/environment.md （高）：OPENCLAW_STATE_DIR 覆盖状态目录（默认 ~/.openclaw，
//     会展开 ~）；OPENCLAW_HOME 替换家目录；OPENCLAW_PROFILE=<名> 时默认目录是 ~/.openclaw-<名>；显式 STATE_DIR 优先。
//   - codeburn 源码 src/providers/openclaw.ts （中高）：transcript_events 表列 session_id、seq、event_json、created_at(毫秒)、
//     可选 event_zstd（zstd 压缩的同一行）；新旧两代逐行格式完全相同（迁移时原样抄进 event_json）；
//     SQLite 里已有的 sessionId，跳过同名 JSONL；旧名字目录 ~/.clawdbot、~/.moltbot、~/.moldbot；
//     工具块 type 为 toolCall 或 tool_use，参数在 arguments；当前模型看 model_change.modelId 和 custom(model-snapshot).data.modelId。
//   - pi 智能体会话格式 https://docs.pi.dev/latest/session-format （高）：首行 {type:'session',id,timestamp,cwd}，
//     其余行 {type,id,parentId,timestamp(ISO)}；message.role 为 user/assistant/toolResult；
//     用量 {input,output,cacheRead,cacheWrite,totalTokens,cost}；message.timestamp 是毫秒。
//
// 猜的部分（资料不足，取不到就留空）：
//   - 渠道：按 deliveryContext.channel → lastChannel → channel → origin.provider/channel → sessionKey 第三段 的顺序取。
//     统计层只认 cwd，所以把渠道当「项目」放进 cwd：'渠道/telegram'。没有渠道时用 '智能体/<agentId>'
//     （会话头的 cwd 都是同一个工作区目录，当项目没意义）。渠道名的取值（是否有 feishu、wechat 等）没核实。
//   - 不是人说的话：sessionKey 以 cron: / hook: 开头的整段会话（全部事件加 sub:true，不算会话数、不算人话，令牌照算）；
//     主会话里的心跳、定时任务、系统事件消息靠文字特征认（HEARTBEAT、[cron:…]、System: 开头等）和
//     message 上可能有的 provenance/origin/source 字段，这些字段名是猜的。
//   - 子代理：sessionKey 里带 :subagent: 的会话加 sub:true（写法是猜的）。
//   - 聊天软件进来的消息开头可能带 [Telegram 某人 id:… 时间] 这样的信封，剥掉（格式是猜的，只剥带渠道名或日期的方括号）。
//   - 会话行表：先认 session_nodes(entry_json)，再认任何带 entry_json 列的表；sessionKey 列名不确定，按列名里带 key 的取。

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, listDirs, readJSON, statOf, walk } from '../node/io.js';
import { eachLine } from '../node/lines.js';
import { withBigDB } from '../node/sqlite-big.js';

const CHANNELS = 'telegram|whatsapp|signal|discord|slack|imessage|bluebubbles|feishu|lark|wechat|weixin|wecom|dingtalk|qq|line|matrix|teams|msteams|googlechat|mattermost|zalo|nostr|webchat|email|sms|irc|twitch|tlon|nextcloud|synology';
const ENVELOPE = new RegExp('^\\s*\\[(?:[^\\]\\n]*\\b(?:' + CHANNELS + ')\\b[^\\]\\n]*|[^\\]\\n]*\\d{4}-\\d{2}-\\d{2}[^\\]\\n]*)\\]\\s*', 'i');
const SYSTEMISH = /^\s*(\[(cron|heartbeat|system|hook|automation|exec)[:\]\s]|System:|SYSTEM:|<system|Read HEARTBEAT\.md|HEARTBEAT|\[Scheduled|\[Automation)/;
const HUMAN_KINDS = new Set(['user', 'human', 'channel', 'inbound', 'message', 'chat', 'direct', '']);

function expandHome(p, home) {
  if (!p || typeof p !== 'string') return '';
  const s = p.trim();
  if (!s || s === 'undefined' || s === 'null') return '';
  if (s === '~') return home;
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(home, s.slice(2));
  return s;
}

// 状态目录候选（按官方环境变量说明），返回存在的、去重的
export function stateDirs(io) {
  const env = io.env || {};
  const home = expandHome(env.OPENCLAW_HOME, io.home) || io.home;
  const out = [];
  const explicit = expandHome(env.OPENCLAW_STATE_DIR, home);
  if (explicit) out.push(explicit);
  const prof = (env.OPENCLAW_PROFILE || '').trim();
  if (prof && prof !== 'default' && prof !== 'undefined' && prof !== 'null') out.push(path.join(home, '.openclaw-' + prof));
  for (const n of ['.openclaw', '.clawdbot', '.moltbot', '.moldbot']) out.push(path.join(home, n));
  const seen = new Set();
  return out.filter((d) => {
    const k = path.resolve(d).toLowerCase();
    if (seen.has(k) || !exists(path.join(d, 'agents'))) return false;
    seen.add(k);
    return true;
  });
}

function channelOf(entry, key) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const pick = (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : '');
  let ch =
    pick(e.deliveryContext && e.deliveryContext.channel) ||
    pick(e.lastChannel) ||
    pick(e.channel) ||
    pick(e.origin && (e.origin.provider || e.origin.channel)) ||
    pick(e.provider);
  if (!ch && typeof key === 'string') {
    const parts = key.split(':');
    // agent:<agentId>:<channel>:group:<id> / agent:<agentId>:<channel>:channel:<id> / …:room:<id> / …:direct:<id>
    if (parts[0] === 'agent' && parts.length >= 4 && !['main', 'subagent', 'global', 'unknown'].includes(parts[2])) ch = pick(parts[2]);
  }
  return ch.replace(/[^\w.-]/g, '').slice(0, 32);
}

function autoKind(key) {
  if (typeof key !== 'string') return '';
  if (/^(cron|hook|webhook|automation|heartbeat):/i.test(key)) return 'auto';
  if (/:subagent:|^subagent:/i.test(key)) return 'sub';
  return '';
}

function infoOf(entry, key, agent) {
  const kind = autoKind(key);
  const ch = channelOf(entry, key);
  const title = (entry && (entry.label || entry.displayName || entry.subject)) || '';
  return { key: key || '', kind, cwd: ch ? '渠道/' + ch : kind === 'auto' ? '定时任务' : '智能体/' + agent, title: typeof title === 'string' ? title : '' };
}

function addIndex(map, obj, agent) {
  if (!obj || typeof obj !== 'object') return;
  for (const [key, entry] of Object.entries(obj)) {
    if (!entry || typeof entry !== 'object') continue;
    const sid = entry.sessionId;
    if (typeof sid === 'string' && sid && !map.has(sid)) map.set(sid, infoOf(entry, key, agent));
    if (typeof entry.sessionFile === 'string' && entry.sessionFile) {
      const base = path.basename(entry.sessionFile).replace(/\.jsonl.*$/, '');
      if (base && !map.has(base)) map.set(base, infoOf(entry, key, agent));
    }
  }
}

function zstdText(buf) {
  if (!buf || typeof zlib.zstdDecompressSync !== 'function') return null;
  try {
    return zlib.zstdDecompressSync(Buffer.from(buf), { maxOutputLength: 8 * 1024 * 1024 }).toString('utf8');
  } catch {
    return null;
  }
}

// 读一个智能体 SQLite 里的会话行，得到 sessionId → 渠道等信息
function sqliteIndex(db, map, agent) {
  const tables = db.tables();
  const cand = tables.includes('session_nodes') ? ['session_nodes'] : [];
  for (const t of tables) if (t !== 'session_nodes' && t !== 'transcript_events') cand.push(t);
  for (const t of cand) {
    if (!/^\w+$/.test(t)) continue;
    let cols;
    try {
      cols = db.all(`PRAGMA table_info(${t})`).map((c) => c.name);
    } catch {
      continue;
    }
    if (!cols.includes('entry_json')) continue;
    const keyCol = cols.find((c) => /^(session_key|sessionkey|key)$/i.test(c)) || cols.find((c) => /key/i.test(c));
    const sql = `SELECT ${keyCol ? keyCol + ' AS k, ' : ''}entry_json AS v FROM ${t}`;
    try {
      db.each(sql, [], (r) => {
        let e;
        try {
          e = JSON.parse(typeof r.v === 'string' ? r.v : Buffer.from(r.v).toString('utf8'));
        } catch {
          return;
        }
        const key = r.k != null ? String(r.k) : e.sessionKey || e.key || '';
        addIndex(map, { [key]: e }, agent);
      });
    } catch {}
  }
}

function blocksText(c) {
  if (typeof c === 'string') return { text: c, other: false };
  if (!Array.isArray(c)) return { text: '', other: false };
  let text = '';
  let other = false;
  for (const b of c) {
    if (!b) continue;
    if (b.type === 'text' && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
    else other = true;
  }
  return { text, other };
}

function actOf(name) {
  const n = String(name || '').toLowerCase();
  switch (n) {
    case 'bash':
    case 'exec':
    case 'process':
    case 'shell':
      return 'run';
    case 'read':
      return 'read';
    case 'edit':
    case 'multiedit':
    case 'apply_patch':
    case 'patch':
      return 'edit';
    case 'write':
      return 'write';
    case 'grep':
    case 'find':
    case 'glob':
    case 'ls':
    case 'search':
      return 'search';
    case 'web_search':
    case 'web_fetch':
    case 'fetch':
      return 'web';
    case 'browser':
      return 'browser';
    case 'task':
    case 'dispatch_agent':
    case 'sessions_spawn':
    case 'subagents':
    case 'sessions_send':
      return 'agent';
    case 'todo':
    case 'todowrite':
    case 'cron':
      return 'plan';
    case 'image':
    case 'image_generate':
      return 'image';
  }
  if (n.startsWith('mcp') || n.includes('__')) return 'mcp';
  if (n.startsWith('skill')) return 'skill';
  return 'other';
}

function toolEvent(b, base) {
  const name = String(b.name || '');
  const args = (b.arguments && typeof b.arguments === 'object' ? b.arguments : b.input && typeof b.input === 'object' ? b.input : null) || {};
  const ev = { ...base, k: 't', name: name.slice(0, 60), act: actOf(name) };
  const file = args.path || args.file_path || args.filePath || args.file;
  if (ev.act === 'run' && typeof args.command === 'string') ev.cmd = args.command.slice(0, 80);
  if (ev.act === 'edit' && typeof file === 'string') {
    ev.file = file;
    ev.edit = 1;
    if (typeof args.oldText === 'string' || typeof args.newText === 'string') {
      ev.add = countLines(args.newText);
      ev.del = countLines(args.oldText);
    } else if (typeof args.old_string === 'string' || typeof args.new_string === 'string') {
      ev.add = countLines(args.new_string);
      ev.del = countLines(args.old_string);
    } else if (Array.isArray(args.edits)) {
      ev.add = 0;
      ev.del = 0;
      for (const e of args.edits) {
        ev.add += countLines(e && (e.newText || e.new_string));
        ev.del += countLines(e && (e.oldText || e.old_string));
      }
    }
  }
  if (ev.act === 'write' && typeof file === 'string') {
    ev.file = file;
    ev.edit = 1;
    ev.add = countLines(args.content);
  }
  return ev;
}

function isAutoMessage(m, entry) {
  for (const o of [m, entry]) {
    if (!o) continue;
    const p = o.provenance || o.origin || o.trigger;
    const kind = p && typeof p === 'object' ? p.kind || p.type || p.source : typeof p === 'string' ? p : '';
    if (kind && !HUMAN_KINDS.has(String(kind).toLowerCase())) return true;
    if (typeof o.source === 'string' && /^(cron|heartbeat|system|hook|automation|exec)/i.test(o.source)) return true;
    if (o.synthetic === true || o.isMeta === true) return true;
  }
  return false;
}

// 一个会话的逐行解析器（JSONL 和 SQLite 共用）
function sessionReader(ctx, info, defaultSid, fallbackT) {
  const st = ctx.state;
  const sub = info.kind === 'auto' || info.kind === 'sub';
  let sid = defaultSid;
  let headerT = 0;
  let model = '';
  let lastT = 0;
  let any = false;
  const self = {
    sid: () => sid,
    feed(o, rowT) {
      if (!o || typeof o !== 'object') {
        ctx.bad();
        return;
      }
      const type = o.type;
      if (type === 'session') {
        if (typeof o.id === 'string' && o.id && !defaultSid) sid = o.id;
        headerT = toMs(o.timestamp) || headerT;
        return;
      }
      if (type === 'model_change') {
        if (o.modelId) model = cleanModel(String(o.modelId));
        return;
      }
      if (type === 'custom' && o.customType === 'model-snapshot') {
        if (o.data && o.data.modelId) model = cleanModel(String(o.data.modelId));
        return;
      }
      if (type !== 'message') return; // compaction、branch_summary、custom_message（扩展注入）、label 等都不是对话
      const m = o.message;
      if (!m || typeof m !== 'object') {
        ctx.bad();
        return;
      }
      if (o.supersedesEntryId) return; // 改写时重新追加的副本，原来那条已经算过
      if (o.id) {
        const h = h53(sid + '\u0000' + o.id);
        if (st.ids.has(h)) return;
        st.ids.add(h);
      }
      let t = toMs(o.timestamp);
      if (!(t > 1e12)) t = toMs(m.timestamp);
      if (!(t > 1e12)) t = rowT > 1e12 ? rowT : 0;
      if (!(t > 1e12)) t = lastT || headerT || fallbackT || 0;
      if (!t) {
        ctx.bad();
        return;
      }
      lastT = t;
      const base = { sid, t, cwd: info.cwd };
      if (sub) base.sub = true;
      const role = m.role;
      if (role === 'user') {
        if (sub) return;
        const { text: raw, other } = blocksText(m.content);
        if (isAutoMessage(m, o) || SYSTEMISH.test(raw)) return;
        let text = raw;
        for (let i = 0; i < 3 && ENVELOPE.test(text); i++) text = text.replace(ENVELOPE, '');
        text = text.trim();
        if (!text && !other) return;
        any = true;
        ctx.emit({ ...base, k: 'u', text });
        return;
      }
      if (role !== 'assistant') return; // toolResult、system 不是人话也不是回复
      const content = Array.isArray(m.content) ? m.content : [];
      let chars = 0;
      for (const b of content) {
        if (!b) continue;
        if (b.type === 'text' && typeof b.text === 'string') chars += b.text.length;
        else if ((b.type === 'toolCall' || b.type === 'tool_use') && b.name) ctx.emit(toolEvent(b, base));
      }
      if (typeof m.content === 'string') chars += m.content.length;
      const u = m.usage && typeof m.usage === 'object' ? m.usage : {};
      const num = (v) => (typeof v === 'number' && v > 0 ? v : 0);
      const ev = { ...base, k: 'a', model: cleanModel(m.model) || model, in: num(u.input), out: num(u.output), cr: num(u.cacheRead), cw: num(u.cacheWrite), chars };
      if (!ev.in && !ev.out && !chars && !content.length && m.stopReason === 'error') return;
      // 和 Claude Code 的读取器同一口径：每条助手消息（= 一次模型调用，带自己的用量）算一次回复。
      // 调工具→再回复的一轮会算成几次，这和 claude.js 一致。
      any = true;
      ctx.emit(ev);
    },
    done() {
      if (any && info.title && !sub) ctx.emit({ k: 's', sid, t: lastT, title: info.title, cwd: info.cwd });
    },
  };
  return self;
}

export default {
  id: 'openclaw',
  name: 'OpenClaw',
  full: 'OpenClaw 个人智能体',

  find(io) {
    const files = [];
    for (const root of stateDirs(io)) {
      for (const agentDir of listDirs(path.join(root, 'agents'))) {
        const agent = path.basename(agentDir);
        const group = 'openclaw:' + agentDir;
        const dbPath = path.join(agentDir, 'agent', 'openclaw-agent.sqlite');
        const index = path.join(agentDir, 'sessions', 'sessions.json');
        const common = { group, agent, db: exists(dbPath) ? dbPath : '', index: exists(index) ? index : '' };
        const s = statOf(dbPath);
        if (s && !s.dir) files.push({ ...s, ...common, kind: 'sqlite' });
        // 旧版逐行文件。已迁移的会被改名 *.jsonl.deleted.<时间> 或挪进 session-sqlite-import-archive/，都不读
        for (const f of walk(path.join(agentDir, 'sessions'), { keep: (full, name) => name.endsWith('.jsonl'), maxDepth: 0 })) files.push({ ...f, ...common, kind: 'jsonl' });
      }
    }
    return files;
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.ids) st.ids = new Set();
    // 每组（一个智能体）只建一次：会话索引 + SQLite 里已有的会话
    if (!st.index) {
      st.index = new Map();
      st.inDb = new Set();
      if (file.index) addIndex(st.index, readJSON(file.index), file.agent);
      if (file.db) {
        withBigDB(file.db, (db) => {
          sqliteIndex(db, st.index, file.agent);
          if (db.has('transcript_events')) db.each('SELECT DISTINCT session_id AS s FROM transcript_events', [], (r) => r.s && st.inDb.add(String(r.s)));
        });
      }
    }
    const info = (sid) => st.index.get(sid) || infoOf(null, '', file.agent);
    if (file.kind === 'sqlite') {
      const ok = withBigDB(file.path, (db) => {
        if (!db.has('transcript_events')) return true;
        let cols = [];
        try {
          cols = db.all('PRAGMA table_info(transcript_events)').map((c) => c.name);
        } catch {}
        const z = cols.includes('event_zstd') ? ', event_zstd AS z' : '';
        const ca = cols.includes('created_at') ? ', created_at AS c' : '';
        let cur = null;
        let curSid = null;
        db.each(`SELECT session_id AS s, event_json AS j${z}${ca} FROM transcript_events ORDER BY session_id, seq`, [], (r) => {
          const sid = r.s == null ? '' : String(r.s);
          if (sid !== curSid) {
            if (cur) cur.done();
            curSid = sid;
            cur = sessionReader(ctx, info(sid), sid, 0);
          }
          let text = typeof r.j === 'string' ? r.j : r.j != null ? Buffer.from(r.j).toString('utf8') : null;
          if (text == null && r.z != null) text = zstdText(r.z);
          if (text == null) {
            ctx.bad();
            return;
          }
          let o;
          try {
            o = JSON.parse(text);
          } catch {
            ctx.bad();
            return;
          }
          cur.feed(o, toMs(typeof r.c === 'bigint' ? Number(r.c) : r.c));
        });
        if (cur) cur.done();
        return true;
      });
      if (ok === undefined) ctx.bad();
      ctx.bytes(file.size || 0);
      return;
    }
    // 旧版 JSONL：文件名就是 sessionId（Telegram 话题是 <sessionId>-topic-<threadId>.jsonl）
    const base = path.basename(file.path, '.jsonl');
    const sid0 = base.replace(/-topic-.+$/, '');
    if (st.inDb.has(base) || st.inDb.has(sid0)) {
      ctx.bytes(file.size || 0);
      return; // 已经导入 SQLite，以库为准
    }
    const inf = st.index.get(base) || st.index.get(sid0) || infoOf(null, '', file.agent);
    const rd = sessionReader(ctx, inf, base, file.mtime || 0);
    eachLine(
      file.path,
      (line) => {
        let o;
        try {
          o = JSON.parse(line);
        } catch {
          ctx.bad();
          return;
        }
        rd.feed(o, 0);
      },
      null,
      ctx.bytes
    );
    rd.done();
  },
};
