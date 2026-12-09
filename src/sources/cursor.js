// Cursor（编辑器里的 AI 对话：Chat / Composer / Agent）
//
// 本机没装 Cursor，下面全部照公开资料写，路径和字段都「未验证」。依据（2026-12-04 核对过源码）：
//   - codeburn 的 Cursor 解析器 src/providers/cursor.ts 和 docs/providers/cursor.md
//     （https://github.com/getagentseal/codeburn ，可信度中高）。从源码确认的：
//       · 对话正文在全局库 cursorDiskKV 表，键 composerData:<composerId>、bubbleId:<composerId>:<bubbleId>
//       · bubble.type 1 = 用户、2 = 助手；bubble.createdAt 在新版里是 ISO 字符串（它用 Date.parse 解析、
//         用字符串比较过滤），composerData.createdAt 是毫秒整数
//       · bubble.tokenCount.{inputTokens,outputTokens} 新版几乎总是 0；modelInfo.modelName 为 'default' 表示自动选模型
//       · 键 bubbleId:<x>:<y> 里 composerId 段带换行的是工具调用的子行，不是独立对话，要跳过
//       · 工作区库 workspaceStorage/<hash>/state.vscdb 的 ItemTable 里 'composer.composerData'
//         或新名字 'composer.composerHeaders'，值 { allComposers:[{composerId}] }；同目录 workspace.json 的 folder 是项目 URI
//       · 大库要用键范围查询（key >= 'composerData:' AND key < 'composerData;'），value 可能是 BLOB
//   - 内部调研笔记（论坛恢复帖、memorph）：fullConversationHeadersOnly 是消息顺序；
//     旧版 composerData 里直接内嵌 conversation 数组；新版有 conversationMap；Agent 模式每条可见消息约 50 行 bubble。
//
// 以下是猜的（资料里没有，按常见开源导出工具的写法兜底，取不到就留空，绝不抛错）：
//   - bubble.toolFormerData.{name, rawArgs|params} 是 Agent 的工具调用（工具名和参数字段名）
//   - bubble.timingInfo.clientStartTime（毫秒）作为 createdAt 缺失时的时间兜底
//   - 很老的版本（2024 年前的 Chat 面板）把对话放在工作区库 ItemTable 的
//     'workbench.panel.aichat.view.aichat.chatdata' 键里：{ tabs:[{ tabId, chatTitle, lastSendTime, bubbles:[{ id, type:'user'|'ai', text }] }] }
//   - 'aiService.generations'（每次提问一条，带 unixMs）没读：它和上面的用户气泡重复，又分不清是 Chat 还是补全，
//     读了只会多算。
//
// 计数口径：
//   - 一轮 = 一个用户气泡 + 后面所有助手气泡。助手的第一个气泡算一次回复，后面的（工具调用、思考、分段正文）
//     都是 more:true，只补字数和令牌，避免 Agent 模式一句话被算成几十次回复。
//   - 令牌数：气泡上 tokenCount 大于 0 才报，否则不报（不估算）。
//   - 子对话（composerData.subagentInfo 有值，或出现在别人的 subComposerIds 里）的事件加 sub:true，不发 u。
//   - 同一个气泡按 composerId + bubbleId 去重（新库里同一气泡会被改写多次；旧版内嵌数组和独立行也可能重复）。
//
// 位置（照公开资料，未验证）：
//   Windows %APPDATA%\Cursor\User\globalStorage\state.vscdb
//   苹果    ~/Library/Application Support/Cursor/User/globalStorage/state.vscdb
//   Linux   ~/.config/Cursor/User/globalStorage/state.vscdb（认 XDG_CONFIG_HOME，io.appData 已处理）
//   工作区库 .../Cursor/User/workspaceStorage/<hash>/state.vscdb，同目录 workspace.json
// 库可能几个 G 到几十 G：超过 2G 不抄副本，改为只读直开（见 src/node/sqlite-big.js）。
// Cursor 命令行版（cursor-agent，~/.cursor/projects/*/agent-transcripts）没读，格式资料不足。

import path from 'node:path';
import { cleanModel, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, listDirs, readJSON, statOf } from '../node/io.js';
import { withBigDB } from '../node/sqlite-big.js';
import { withDB } from '../node/sqlite.js';

const LEGACY_CHAT_KEY = 'workbench.panel.aichat.view.aichat.chatdata';

function parseJSON(v) {
  if (v == null) return null;
  if (typeof v !== 'string') {
    try {
      v = Buffer.from(v).toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

// file:///c%3A/Users/me/proj → c:/Users/me/proj；vscode-remote://ssh-remote+box/home/me/p → ssh-remote+box:/home/me/p
export function uriToPath(uri) {
  if (!uri || typeof uri !== 'string') return '';
  let s = uri;
  const m = /^([a-z][\w+.-]*):\/\/([^/]*)(.*)$/i.exec(s);
  if (m) {
    let rest = m[3];
    try {
      rest = decodeURIComponent(rest);
    } catch {}
    if (m[1].toLowerCase() === 'file') {
      if (/^\/[a-zA-Z]:/.test(rest)) rest = rest.slice(1);
      return m[2] ? '//' + m[2] + rest : rest;
    }
    let auth = m[2];
    try {
      auth = decodeURIComponent(auth);
    } catch {}
    return auth + ':' + rest;
  }
  try {
    s = decodeURIComponent(s);
  } catch {}
  return s;
}

function folderOf(ws) {
  if (!ws || typeof ws !== 'object') return '';
  if (typeof ws.folder === 'string') return uriToPath(ws.folder);
  if (typeof ws.workspace === 'string') return uriToPath(ws.workspace); // 多根工作区：.code-workspace 文件
  return '';
}

// 工具名归类。Cursor 的工具名各版本不同（read_file / read_file_v2 / run_terminal_cmd / Shell …），按词根认
function actOf(name) {
  const n = String(name || '').toLowerCase();
  if (!n) return 'other';
  if (n.startsWith('mcp')) return /browser|playwright|chrome/.test(n) ? 'browser' : 'mcp';
  if (/terminal|shell|run_command|bash|^run_/.test(n)) return 'run';
  if (/todo|plan/.test(n)) return 'plan';
  if (/web_search|web_fetch|fetch_url|^web/.test(n)) return 'web';
  if (/search|grep|glob|list_dir|find|codebase/.test(n)) return 'search';
  if (/^read|read_file|lint/.test(n)) return 'read';
  if (/create_file|^write|new_file/.test(n)) return 'write';
  if (/edit|replace|patch|apply|delete_file/.test(n)) return 'edit';
  if (/task|agent/.test(n)) return 'agent';
  if (/image/.test(n)) return 'image';
  return 'other';
}

function toolEvent(b, base) {
  const tf = b && b.toolFormerData;
  if (!tf || typeof tf !== 'object') return null;
  const name = typeof tf.name === 'string' && tf.name ? tf.name : typeof tf.tool === 'string' ? tf.tool : '';
  if (!name) return null;
  const ev = { ...base, k: 't', name: name.slice(0, 60), act: actOf(name) };
  let args = tf.params != null ? tf.params : tf.rawArgs;
  if (typeof args === 'string') args = parseJSON(args);
  if (args && typeof args === 'object') {
    const file = args.target_file || args.targetFile || args.relative_workspace_path || args.relativeWorkspacePath || args.file_path || args.filePath || args.path;
    if ((ev.act === 'edit' || ev.act === 'write') && typeof file === 'string') {
      ev.file = file;
      ev.edit = 1;
    }
    const cmd = args.command || args.cmd;
    if (ev.act === 'run' && typeof cmd === 'string') ev.cmd = cmd.slice(0, 80);
  }
  return ev;
}

function bubbleTime(b, fallback) {
  if (b) {
    let t = toMs(b.createdAt);
    if (t > 0) return t;
    const ti = b.timingInfo;
    if (ti && typeof ti === 'object') {
      t = toMs(ti.clientStartTime) || toMs(ti.clientRpcSendTime) || toMs(ti.clientEndTime);
      if (t > 0) return t;
    }
    t = toMs(b.timestamp) || toMs(b.unixMs);
    if (t > 0) return t;
  }
  return fallback || 0;
}

function plainRich(rt) {
  // richText 是 ProseMirror/Lexical 文档的 JSON，只取 text 字段拼起来
  const doc = typeof rt === 'string' ? parseJSON(rt) : rt;
  if (!doc || typeof doc !== 'object') return '';
  let out = '';
  const walk = (n, d) => {
    if (!n || typeof n !== 'object' || d > 40) return;
    if (typeof n.text === 'string') out += n.text;
    const kids = n.children || n.content || (n.root && [n.root]);
    if (Array.isArray(kids)) for (const k of kids) walk(k, d + 1);
    if (n.type === 'paragraph') out += '\n';
  };
  walk(doc.root || doc, 0);
  return out.trim();
}

function userText(b) {
  if (typeof b.text === 'string' && b.text.trim()) return b.text.trim();
  if (b.richText) return plainRich(b.richText);
  if (typeof b.rawText === 'string') return b.rawText.trim();
  return '';
}

// 把一个对话里的气泡按顺序交出事件
function emitComposer(cid, recs, meta, ctx, cwdOf) {
  const order = meta && meta.order;
  recs.sort((a, b) => {
    if (order) {
      const ia = order.has(a.bid) ? order.get(a.bid) : Infinity;
      const ib = order.has(b.bid) ? order.get(b.bid) : Infinity;
      if (ia !== ib) return ia - ib;
    }
    return a.t - b.t || a.n - b.n;
  });
  const sub = !!(meta && meta.sub);
  const cwd = cwdOf(cid, meta);
  let inTurn = false;
  let lastT = 0;
  let any = false;
  for (const r of recs) {
    const t = r.t || lastT || (meta && meta.t0) || 0;
    if (!t) {
      ctx.bad();
      continue;
    }
    lastT = t;
    const base = { sid: cid, t, cwd };
    if (sub) base.sub = true;
    if (r.type === 1) {
      inTurn = false;
      any = true;
      if (!sub) ctx.emit({ ...base, k: 'u', text: r.text });
      continue;
    }
    if (r.tool) ctx.emit({ ...r.tool, ...base });
    const ev = { ...base, k: 'a', model: r.model || (meta && meta.model) || '', out: r.out, chars: r.chars };
    if (!inTurn) {
      ev.in = r.in;
      inTurn = true;
      any = true;
      ctx.emit(ev);
    } else if (r.out || r.chars || r.in) {
      ev.more = true;
      if (r.in) ev.in = r.in;
      ctx.emit(ev);
    }
  }
  if (any && meta && meta.title && !sub) ctx.emit({ k: 's', sid: cid, t: meta.t0 || lastT, title: meta.title, cwd });
}

function modelName(m) {
  if (!m || typeof m !== 'string') return '';
  if (m === 'default' || m === 'auto') return 'cursor-auto';
  return cleanModel(m);
}

// 一个气泡 JSON → 精简记录（只留统计要的东西，大库里也省内存）
function recOf(b, bid, n, fallbackT) {
  if (!b || typeof b !== 'object') return null;
  let type = b.type;
  if (type === 'user') type = 1;
  else if (type === 'ai' || type === 'assistant') type = 2;
  if (type !== 1 && type !== 2) return null;
  const r = { bid, n, type, t: bubbleTime(b, fallbackT) };
  if (type === 1) {
    r.text = userText(b);
    return r;
  }
  const tc = b.tokenCount || {};
  r.in = tc.inputTokens > 0 ? tc.inputTokens : 0;
  r.out = tc.outputTokens > 0 ? tc.outputTokens : 0;
  r.chars = typeof b.text === 'string' ? b.text.length : 0;
  r.model = modelName(b.modelInfo && b.modelInfo.modelName) || modelName(b.modelType);
  r.tool = toolEvent(b, {});
  return r;
}

function metaOf(cid, c) {
  const meta = { t0: toMs(c.createdAt) || 0, t1: toMs(c.lastUpdatedAt) || 0, title: '', model: '', sub: !!c.subagentInfo, ws: '' };
  if (typeof c.name === 'string' && c.name.trim()) meta.title = c.name.trim();
  const mc = c.modelConfig;
  if (mc && typeof mc === 'object') meta.model = modelName(mc.modelName);
  const wi = c.workspaceIdentifier;
  if (wi && typeof wi === 'object') {
    const u = wi.uri;
    meta.ws = (u && (u.fsPath || (u.external && uriToPath(u.external)) || (u.path && uriToPath('file://' + u.path)))) || '';
  }
  if (Array.isArray(c.fullConversationHeadersOnly) && c.fullConversationHeadersOnly.length) {
    meta.order = new Map();
    c.fullConversationHeadersOnly.forEach((h, i) => {
      if (h && typeof h.bubbleId === 'string' && !meta.order.has(h.bubbleId)) meta.order.set(h.bubbleId, i);
    });
  }
  return meta;
}

// 从工作区库建「对话 → 项目目录」对照表；顺带把老版本 Chat 面板的对话收进来
function loadWorkspaces(wsList, st) {
  if (st.wsMap) return;
  st.wsMap = new Map();
  st.legacy = [];
  for (const ws of wsList || []) {
    const folder = folderOf(readJSON(path.join(ws, 'workspace.json')));
    const db = path.join(ws, 'state.vscdb');
    if (!exists(db)) continue;
    withDB(db, (d) => {
      if (!d.has('ItemTable')) return;
      const rows = d.all(
        "SELECT key, CAST(value AS TEXT) AS v FROM ItemTable WHERE key IN ('composer.composerData', 'composer.composerHeaders', ?)",
        LEGACY_CHAT_KEY
      );
      for (const r of rows) {
        const o = parseJSON(r.v);
        if (!o || typeof o !== 'object') continue;
        if (r.key === LEGACY_CHAT_KEY) {
          if (Array.isArray(o.tabs)) st.legacy.push({ folder, ws, tabs: o.tabs });
          continue;
        }
        if (!Array.isArray(o.allComposers)) continue;
        for (const c of o.allComposers) {
          if (c && typeof c.composerId === 'string' && folder && !st.wsMap.has(c.composerId)) st.wsMap.set(c.composerId, folder);
        }
      }
    });
  }
}

export default {
  id: 'cursor',
  name: 'Cursor',
  full: 'Cursor 编辑器',

  find(io) {
    const roots = [path.join(io.appData, 'Cursor', 'User')];
    const files = [];
    for (const user of roots) {
      const ws = listDirs(path.join(user, 'workspaceStorage')).filter((d) => exists(path.join(d, 'state.vscdb')));
      const g = statOf(path.join(user, 'globalStorage', 'state.vscdb'));
      // 全局库和工作区库放进同一组：工作区库变了（新项目、老 Chat 面板的对话）缓存也会失效。
      // 每个文件都带着工作区名单，不管哪个先到，parse 都会先建好「对话 → 项目」对照表。
      if (g && !g.dir) files.push({ ...g, group: 'cursor:' + user, kind: 'global', ws });
      for (const d of ws) {
        const s = statOf(path.join(d, 'state.vscdb'));
        if (s) files.push({ ...s, group: 'cursor:' + user, kind: 'ws', ws });
      }
    }
    // 没有全局库就什么都不交（只有工作区库的极老版本也会有全局库）
    return files.some((f) => f.kind === 'global') ? files : [];
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.seen) st.seen = new Set();
    loadWorkspaces(file.ws, st);
    if (file.kind === 'global') this._global(file, ctx);
    // 老版本 Chat 面板的对话只发一次（不管哪个文件先到）
    if (!st.legacyDone && st.legacy) {
      st.legacyDone = true;
      this._legacy(ctx);
    }
    ctx.bytes(file.size || 0);
  },

  _global(file, ctx) {
    const st = ctx.state;
    const cwdOf = (cid, meta) => st.wsMap.get(cid) || (meta && meta.ws) || '';
    const ok = withBigDB(file.path, (db) => {
      if (!db.has('cursorDiskKV')) return true;
      const metas = new Map();
      const subIds = new Set();
      const inline = new Map(); // 旧版内嵌在 composerData 里的气泡
      db.each("SELECT key, CAST(value AS TEXT) AS v FROM cursorDiskKV WHERE key >= 'composerData:' AND key < 'composerData;'", [], (row) => {
        const cid = String(row.key).slice('composerData:'.length);
        if (!cid || /[\r\n\0]/.test(cid)) return;
        const c = parseJSON(row.v);
        if (!c || typeof c !== 'object') {
          ctx.bad();
          return;
        }
        const meta = metaOf(cid, c);
        metas.set(cid, meta);
        if (Array.isArray(c.subComposerIds)) for (const s of c.subComposerIds) if (typeof s === 'string') subIds.add(s);
        const recs = [];
        let n = 0;
        const conv = Array.isArray(c.conversation) ? c.conversation : c.conversationMap && typeof c.conversationMap === 'object' ? Object.values(c.conversationMap) : [];
        for (const b of conv) {
          const bid = (b && (b.bubbleId || b.id)) || 'i' + n;
          const r = recOf(b, String(bid), n++, 0);
          if (r) recs.push(r);
        }
        if (recs.length) {
          inline.set(cid, recs);
          // 没有 fullConversationHeadersOnly 时，内嵌数组本身就是顺序
          if (!meta.order) meta.order = new Map(recs.map((r, i) => [r.bid, i]));
        }
      });
      for (const s of subIds) {
        const m = metas.get(s);
        if (m) m.sub = true;
        else metas.set(s, { t0: 0, title: '', model: '', sub: true, ws: '' });
      }

      // 独立的气泡行：先按对话收拢（要排序、要分轮），只留精简记录
      const byComposer = new Map();
      let n = 0;
      db.each("SELECT key, CAST(value AS TEXT) AS v FROM cursorDiskKV WHERE key >= 'bubbleId:' AND key < 'bubbleId;'", [], (row) => {
        const key = String(row.key);
        const a = key.indexOf(':');
        const b = key.indexOf(':', a + 1);
        if (b < 0) return;
        const cid = key.slice(a + 1, b);
        const bid = key.slice(b + 1);
        if (!cid || /[\r\n\0]/.test(cid)) return; // 工具调用的子行
        const h = h53(cid + ':' + bid);
        if (st.seen.has(h)) return;
        const obj = parseJSON(row.v);
        if (!obj) {
          ctx.bad();
          return;
        }
        const r = recOf(obj, bid, n++, 0);
        if (!r) return;
        st.seen.add(h);
        let list = byComposer.get(cid);
        if (!list) byComposer.set(cid, (list = []));
        list.push(r);
      });
      for (const [cid, recs] of inline) {
        let list = byComposer.get(cid);
        if (!list) byComposer.set(cid, (list = []));
        for (const r of recs) {
          const h = h53(cid + ':' + r.bid);
          if (st.seen.has(h)) continue;
          st.seen.add(h);
          list.push(r);
        }
      }
      for (const [cid, recs] of byComposer) {
        const meta = metas.get(cid) || null;
        const fallback = (meta && (meta.t0 || meta.t1)) || 0;
        for (const r of recs) if (!r.t) r.t = fallback;
        emitComposer(cid, recs, meta, ctx, cwdOf);
      }
      return true;
    });
    if (ok === undefined) ctx.bad();
  },

  _legacy(ctx) {
    const st = ctx.state;
    for (const { folder, tabs } of st.legacy) {
      for (const tab of tabs) {
        if (!tab || !Array.isArray(tab.bubbles) || !tab.bubbles.length) continue;
        const sid = 'chat-' + (tab.tabId || h53(JSON.stringify(tab.bubbles[0]).slice(0, 200)).toString(36));
        const t0 = toMs(tab.lastSendTime) || toMs(tab.createdAt) || 0;
        const recs = [];
        let n = 0;
        for (const b of tab.bubbles) {
          const bid = String((b && (b.id || b.bubbleId)) || 'i' + n);
          const h = h53(sid + ':' + bid);
          if (st.seen.has(h)) continue;
          const r = recOf(b, bid, n++, t0);
          if (!r) continue;
          st.seen.add(h);
          recs.push(r);
        }
        if (!recs.length) continue;
        const title = typeof tab.chatTitle === 'string' ? tab.chatTitle.trim() : '';
        emitComposer(sid, recs, { t0, title, model: '', sub: false, ws: folder }, ctx, (c, m) => m.ws);
      }
    }
  },
};
