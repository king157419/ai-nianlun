// OpenCode（开源命令行编程智能体）
// 记录位置：<数据目录>/opencode/opencode.db（SQLite，带 -wal；withDB 会连 wal 一起抄）
//   Windows：~/.local/share/opencode/opencode.db（已验证；OpenCode 在 Windows 上也用这个 XDG 风格路径）
//   Linux：$XDG_DATA_HOME/opencode/，默认 ~/.local/share/opencode/（未验证）
//   苹果：~/.local/share/opencode/（OpenCode 用 xdg-basedir，未验证）
// 表（详见内部调查笔记）：
//   session：每个会话一行，有累计令牌、directory、title、parent_id（子代理会话有值）
//   message：data 是 JSON；用户消息 {role:'user', time.created}；助手消息每一步一条，带 modelID、tokens、time、error
//   part：data 是 JSON；text / reasoning / tool / step-start / step-finish
//   event：较新的事件溯源格式，message.updated.1 / message.part.updated.1 / session.updated.1 里是同样的对象。
//          两边按 id 合并（同一个 id 以 message/part 表为准），哪套有数据都能读。
// 坑：
//   1. 会话级累计令牌和逐条消息的令牌是同一批，只用逐条的；只有某个会话一条消息都拿不到时，才退回会话级
//      （发一个 u 加一个 a，时间用创建、最后更新时间）。
//   2. 缺密钥、被中止等失败请求：带 error 且令牌为 0 → 不算回复。没完成也没令牌的占位消息同样不算。
//   3. 同一会话里模型会变，按每条助手消息的 modelID 算。
//   4. tokens.input 不含缓存读；推理令牌（reasoning）是输出的一部分，并进 out。
//   5. 默认标题是「New session - <时间>」，不当标题用。
//   6. 不碰 account、control_account、credential 表。
// OpenCode 2（2.x，2026-09 起）：还是同一个 opencode.db，但新的东西写进三张新表，旧的 session/message/part 表留着不动：
//   session_v2：列和 session 差不多（directory、parent_id、title、tokens_*、model JSON {id, providerID, variant}）
//   session_message：id、session_id、type（'user' / 'assistant' / …，角色在这一列，不在 data 里）、seq、time_created、data
//                    助手的 data：{ model:{id, providerID, variant}, tokens:{input, output, reasoning, cache:{read, write}}, cost, error, time:{created, completed} }
//   session_part：主键 (message_id, ordinal)，type、call_id、data；工具分片 { type:'tool', name, id, state:{status, input}, time:{created, ran, completed} }
//   升级时旧会话会导入新表（会话 id 不变），旧表成了一份冻住的快照：同一个会话两边都有时只认新表，不重复算。
//   依据官方仓库 anomalyco/opencode 的 packages/core/src/session/sql.ts、packages/schema/src/session-message.ts（2026-12 的 dev 分支）。
//   **没在真实的第二版数据上验证过**，测试用的是照源码结构造的库。
// 更早版本（1.2 以前）的 OpenCode 把会话存成 storage/ 下的一堆 JSON 文件，本机没有样本，暂不认。

import path from 'node:path';
import { cleanModel, countLines } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, walk } from '../node/io.js';
import { withDB } from '../node/sqlite.js';

function actOf(name) {
  switch (name) {
    case 'read':
      return 'read';
    case 'list':
      return 'search';
    case 'edit':
    case 'patch':
    case 'multiedit':
      return 'edit';
    case 'write':
      return 'write';
    case 'bash':
      return 'run';
    case 'grep':
    case 'glob':
    case 'codesearch':
      return 'search';
    case 'webfetch':
    case 'websearch':
      return 'web';
    case 'task':
      return 'agent';
    case 'todowrite':
    case 'todoread':
      return 'plan';
    case 'skill':
      return 'skill';
  }
  if (/browser|playwright|chrome/i.test(name)) return 'browser';
  if (name.includes('_') && !/^(apply_patch)$/.test(name)) return 'mcp';
  return 'other';
}

function parseJSON(s) {
  if (s && typeof s === 'object') return s;
  if (typeof s !== 'string') return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function isDefaultTitle(t) {
  return !t || /^(New session|Child session) - \d{4}-/.test(t);
}

function tokSum(k) {
  if (!k) return 0;
  const c = k.cache || {};
  return (k.input || 0) + (k.output || 0) + (k.reasoning || 0) + (c.read || 0) + (c.write || 0);
}

// 把库里的东西读成 { sessions: Map, msgs: Map, parts: Map(messageId → [part]) }
function load(db) {
  const sessions = new Map();
  const msgs = new Map();
  const partsById = new Map();
  const safeAll = (sql) => {
    try {
      return db.all(sql);
    } catch {
      return [];
    }
  };

  // 先读事件流，再用正式表覆盖
  if (db.has('event')) {
    for (const r of safeAll('select type, data from event order by aggregate_id, seq')) {
      const d = parseJSON(r.data);
      if (!d) continue;
      const type = String(r.type || '');
      if (type.startsWith('session.created') || type.startsWith('session.updated')) {
        const info = d.info;
        if (info && info.id) sessions.set(info.id, { ...(sessions.get(info.id) || {}), ...fromInfo(info) });
      } else if (type.startsWith('message.updated')) {
        const info = d.info;
        if (info && info.id) msgs.set(info.id, { id: info.id, sid: info.sessionID || d.sessionID, data: info });
      } else if (type.startsWith('message.part.updated')) {
        const p = d.part;
        if (p && p.id && p.messageID) partsById.set(p.id, { mid: p.messageID, sid: p.sessionID || d.sessionID, data: p, t: toMs(d.time) || 0 });
      } else if (type.startsWith('message.removed')) {
        const id = d.messageID || (d.info && d.info.id);
        if (id) msgs.delete(id);
      } else if (type.startsWith('message.part.removed')) {
        if (d.partID) partsById.delete(d.partID);
      }
    }
  }
  if (db.has('session')) {
    for (const r of safeAll('select * from session')) {
      if (!r || !r.id) continue;
      const m = parseJSON(r.model) || {};
      sessions.set(r.id, {
        ...(sessions.get(r.id) || {}),
        id: r.id,
        parent: r.parent_id || '',
        cwd: r.directory || '',
        title: r.title || '',
        t0: toMs(r.time_created) || 0,
        t1: toMs(r.time_updated) || 0,
        model: m.id || m.modelID || '',
        tok: { input: r.tokens_input || 0, output: r.tokens_output || 0, reasoning: r.tokens_reasoning || 0, cache: { read: r.tokens_cache_read || 0, write: r.tokens_cache_write || 0 } },
      });
    }
  }
  if (db.has('message')) {
    let rows = safeAll('select id, session_id, time_created, time_updated, data from message');
    if (!rows.length) rows = safeAll('select id, session_id, time_created, data from message');
    for (const r of rows) {
      const d = parseJSON(r.data);
      if (!d || !r.id) continue;
      if (!d.time) d.time = { created: r.time_created };
      msgs.set(r.id, { id: r.id, sid: r.session_id, data: d, tu: toMs(r.time_updated) || 0 });
    }
  }
  if (db.has('part')) {
    for (const r of safeAll('select id, message_id, session_id, time_created, data from part')) {
      const d = parseJSON(r.data);
      if (!d || !r.id) continue;
      partsById.set(r.id, { mid: r.message_id, sid: r.session_id, data: d, t: toMs(r.time_created) || 0 });
    }
  }
  // OpenCode 2 的新表：有就读，同一个会话以新表为准
  if (db.has('session_v2')) {
    const v2 = new Set();
    for (const r of safeAll('select * from session_v2')) {
      if (!r || !r.id) continue;
      v2.add(r.id);
      const m = parseJSON(r.model) || {};
      sessions.set(r.id, {
        id: r.id,
        parent: r.parent_id || '',
        cwd: r.directory || '',
        title: r.title || '',
        t0: toMs(r.time_created) || 0,
        t1: toMs(r.time_updated) || 0,
        model: m.id || '',
        tok: { input: r.tokens_input || 0, output: r.tokens_output || 0, reasoning: r.tokens_reasoning || 0, cache: { read: r.tokens_cache_read || 0, write: r.tokens_cache_write || 0 } },
      });
    }
    const v2msg = new Map();
    if (db.has('session_message')) {
      let rows = safeAll('select id, session_id, type, time_created, time_updated, data from session_message order by session_id, seq');
      if (!rows.length) rows = safeAll('select id, session_id, type, time_created, data from session_message order by session_id, seq');
      for (const r of rows) {
        const d = parseJSON(r.data);
        if (!d || !r.id || !v2.has(r.session_id)) continue;
        d.role = String(r.type || ''); // 角色在 type 列；上下文压缩那次的用量记在 type='compaction' 行
        if (!d.time) d.time = { created: r.time_created };
        if (d.model && d.model.id && !d.modelID) d.modelID = d.model.id;
        v2msg.set(r.id, { id: r.id, sid: r.session_id, data: d, tu: toMs(r.time_updated) || 0 });
      }
    }
    // 升级时旧表的消息带着原编号导进新表；之后接着用 1.x 的话旧表还会更新。
    // 照 CC Switch（session_usage_opencode.rs，提交 39f1059d，Mixed 布局）：按消息编号合并，
    // 同一条取更新时间新的那份（一样新时用新表的），只在一边有的都留着。
    const v2parts = new Set();
    if (db.has('session_part')) for (const r of safeAll('select distinct message_id from session_part')) v2parts.add(r.message_id);
    for (const [id, m] of v2msg) {
      const old = msgs.get(id);
      if (old && old.tu > m.tu) continue;
      msgs.set(id, m);
    }
    for (const [id, pp] of partsById) if (v2parts.has(pp.mid)) partsById.delete(id);
    if (db.has('session_part')) {
      for (const r of safeAll('select message_id, session_id, ordinal, type, time_created, data from session_part')) {
        let d = parseJSON(r.data);
        if (!d || !r.message_id || !v2.has(r.session_id)) continue;
        if (!d.type) d.type = r.type;
        if (d.type === 'tool' && !d.tool && d.name) {
          // 第二版的工具分片：名字在 name，时间在外层 time.created；收拾成和旧版一样的样子
          const st = d.state || {};
          d = { ...d, tool: d.name, state: { ...st, time: { start: (d.time && (d.time.created || d.time.ran)) || r.time_created } } };
        }
        partsById.set('v2:' + r.message_id + ':' + r.ordinal, { mid: r.message_id, sid: r.session_id, data: d, t: (toMs(r.time_created) || 0) + (r.ordinal || 0) / 1000 });
      }
    }
  }
  const parts = new Map();
  for (const p of partsById.values()) {
    let arr = parts.get(p.mid);
    if (!arr) parts.set(p.mid, (arr = []));
    arr.push(p);
  }
  return { sessions, msgs, parts };
}

function fromInfo(info) {
  const m = info.model || {};
  const time = info.time || {};
  return {
    id: info.id,
    parent: info.parentID || '',
    cwd: info.directory || '',
    title: info.title || '',
    t0: toMs(time.created) || 0,
    t1: toMs(time.updated) || 0,
    model: m.id || m.modelID || '',
    tok: info.tokens || null,
  };
}

export default {
  id: 'opencode',
  name: 'OpenCode',
  full: 'OpenCode',

  find(io) {
    const dirs = [path.join(io.share, 'opencode'), path.join(io.home, '.local', 'share', 'opencode')];
    const seen = new Set();
    const out = [];
    for (const d of dirs) {
      const key = path.resolve(d).toLowerCase();
      if (seen.has(key) || !exists(d)) continue;
      seen.add(key);
      out.push(...walk(d, { keep: (full, name) => /^opencode.*\.db$/.test(name), maxDepth: 0 }));
    }
    return out;
  },

  parse(file, ctx) {
    ctx.bytes(file.size);
    const data = withDB(file.path, load);
    if (!data) {
      ctx.bad();
      return;
    }
    const { sessions, msgs, parts } = data;
    const emit = ctx.emit;
    const has = new Set(); // 有逐条消息的会话

    // 子代理会话一路往上找到主会话
    const rootOf = (id) => {
      let cur = id;
      for (let i = 0; i < 20; i++) {
        const s = sessions.get(cur);
        if (!s || !s.parent) return cur;
        cur = s.parent;
      }
      return cur;
    };

    const list = [...msgs.values()].sort((a, b) => (toMs(a.data.time && a.data.time.created) || 0) - (toMs(b.data.time && b.data.time.created) || 0));
    const lastT = new Map();
    for (const m of list) {
      const d = m.data;
      const t = toMs(d.time && d.time.created);
      if (!t || !m.sid) continue;
      const se = sessions.get(m.sid) || {};
      const sub = !!se.parent;
      const sid = sub ? rootOf(m.sid) : m.sid;
      const cwd = (sessions.get(sid) || {}).cwd || se.cwd || (d.path && d.path.cwd) || '';
      const ps = (parts.get(m.id) || []).slice().sort((a, b) => a.t - b.t);
      has.add(m.sid);
      if ((lastT.get(sid) || 0) < t) lastT.set(sid, t);

      if (d.role === 'user') {
        if (sub) continue;
        let text = '';
        for (const p of ps) {
          const pd = p.data;
          if (pd.type === 'text' && typeof pd.text === 'string' && !pd.synthetic && !pd.ignored) text += (text ? '\n' : '') + pd.text;
        }
        emit({ k: 'u', sid, t, text: text.trim(), cwd });
        continue;
      }
      if (d.role === 'compaction') {
        // 第二版把压缩上下文那次请求的用量单独记一行（CC Switch 同样计入；状态 completed / failed 才算完）
        const k = d.tokens || {};
        if (!tokSum(k) || !/^(completed|failed)$/.test(String(d.status || ''))) continue;
        const c = k.cache || {};
        emit({ k: 'a', sid, t, sub, cwd, model: cleanModel(d.modelID || (d.model && (d.model.modelID || d.model.id)) || ''), in: k.input || 0, out: (k.output || 0) + (k.reasoning || 0), cr: c.read || 0, cw: c.write || 0, chars: 0 });
        continue;
      }
      if (d.role !== 'assistant') continue;

      let chars = 0;
      for (const p of ps) {
        const pd = p.data;
        if (pd.type === 'text' && typeof pd.text === 'string' && !pd.synthetic) chars += pd.text.length;
        else if (pd.type === 'tool') {
          const name = String(pd.tool || '');
          if (!name) continue;
          const stt = pd.state || {};
          const a = stt.input && typeof stt.input === 'object' ? stt.input : {};
          const tt = toMs(stt.time && stt.time.start) || t;
          const ev = { k: 't', sid, t: tt, sub, cwd, name, act: actOf(name) };
          if (name === 'edit') {
            ev.file = a.filePath || a.file_path;
            ev.add = countLines(a.newString);
            ev.del = countLines(a.oldString);
            ev.edit = 1;
          } else if (name === 'write') {
            ev.file = a.filePath || a.file_path;
            ev.add = countLines(a.content);
            ev.edit = 1;
          } else if (name === 'bash' && typeof a.command === 'string') {
            ev.cmd = a.command.slice(0, 80);
          }
          emit(ev);
        }
      }
      const k = d.tokens || {};
      const total = tokSum(k);
      // 没有 time.completed 的是还在写、或中途断掉的半截记录：和 CC Switch 一样不算（它的 token 只有一半）
      if (!total || !(d.time && d.time.completed)) continue;
      const c = k.cache || {};
      emit({ k: 'a', sid, t, sub, cwd, model: cleanModel(d.modelID || (d.model && (d.model.modelID || d.model.id)) || ''), in: k.input || 0, out: (k.output || 0) + (k.reasoning || 0), cr: c.read || 0, cw: c.write || 0, chars });
    }

    for (const s of sessions.values()) {
      const sub = !!s.parent;
      const sid = sub ? rootOf(s.id) : s.id;
      if (!has.has(s.id)) {
        // 退路：一条消息都没有，只能用会话级累计
        const k = s.tok;
        const total = tokSum(k);
        if (!s.t0 || !total) continue;
        const c = (k && k.cache) || {};
        if (!sub) emit({ k: 'u', sid, t: s.t0, text: '', cwd: s.cwd });
        emit({ k: 'a', sid, t: s.t1 || s.t0, sub, cwd: s.cwd, model: cleanModel(s.model), in: k.input || 0, out: (k.output || 0) + (k.reasoning || 0), cr: c.read || 0, cw: c.write || 0, chars: 0 });
        lastT.set(sid, Math.max(lastT.get(sid) || 0, s.t1 || s.t0));
      }
      if (!sub && !isDefaultTitle(s.title) && lastT.get(sid)) emit({ k: 's', sid, t: lastT.get(sid), title: s.title, cwd: s.cwd });
    }
  },
};
