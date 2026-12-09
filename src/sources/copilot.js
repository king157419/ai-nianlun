// GitHub Copilot 命令行（也包括 VS Code 里的 Copilot 代理宿主，写的是同一套记录）
// 记录位置：~/.copilot/session-state/<会话编号>/events.jsonl（COPILOT_HOME 可改根目录）
//          Windows 已验证；苹果、Linux 同为 ~/.copilot（未验证）。
// 详见内部调查笔记。本读取器处理的坑：
//   1. 令牌只读 events.jsonl 里的 session.usage_record（逐次调用的增量）；session-store.db 里的
//      assistant_usage_events 是同一批数据，不再读，免得加两遍
//   2. inputTokens 里已经含了缓存读、缓存写 → 交出去的 in 要减掉这两项
//   3. 模型可能是「自动选择」，以用量记录里的 model 为准，不看 selectedModel
//   4. 很多会话目录只有 inuse.*.lock 空壳，没有 events.jsonl，自然跳过
//   5. 子代理里的事件（带 parentToolCallId / agentId）标 sub:true
//   6. 分叉会话可能抄父会话的事件 → 按事件 id 去重（所有会话同一组）
// 不读 config.json（含登录信息）。

import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, listDirs, statOf } from '../node/io.js';
import { eachLine } from '../node/lines.js';

const B = (s) => Buffer.from(s);
const WANT = ['"session.start"', '"user.message"', '"assistant.message"', '"session.usage_record"', '"session.resume"'].map(B);
const INJECT = /^\s*(<(system-reminder|system_notification|current_datetime|reminder|context)[\s>])/;

function actOf(name) {
  switch (name) {
    case 'view':
    case 'read':
    case 'read_file':
    case 'show_file':
      return 'read';
    case 'str_replace':
    case 'str_replace_editor':
    case 'edit':
    case 'apply_patch':
    case 'insert':
      return 'edit';
    case 'create':
    case 'write':
    case 'write_file':
      return 'write';
    case 'bash':
    case 'powershell':
    case 'shell':
    case 'read_bash':
    case 'write_bash':
    case 'read_powershell':
    case 'write_powershell':
    case 'stop_bash':
    case 'stop_powershell':
      return 'run';
    case 'grep':
    case 'glob':
    case 'search':
    case 'tool_search_tool':
      return 'search';
    case 'web_search':
    case 'web_fetch':
    case 'fetch':
      return 'web';
    case 'task':
    case 'read_agent':
    case 'list_agents':
      return 'agent';
    case 'update_todo':
    case 'report_intent':
    case 'todo_write':
      return 'plan';
    case 'skill':
      return 'skill';
  }
  if (/browser|chrome|playwright/i.test(name)) return 'browser';
  if (name.includes('-') || name.includes('__')) return 'mcp';
  return 'other';
}

function parsePatch(s) {
  const out = [];
  if (typeof s !== 'string') return out;
  let cur = null;
  for (const line of s.split('\n')) {
    const m = /^\*\*\* (Add|Update|Delete) File: (.+?)\s*$/.exec(line);
    if (m) {
      out.push((cur = { file: m[2], kind: m[1], add: 0, del: 0 }));
      continue;
    }
    if (!cur || line.startsWith('***') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) cur.add++;
    else if (line.startsWith('-')) cur.del++;
  }
  return out;
}

function toolEvents(tr, base) {
  const name = String(tr.name || '');
  let a = tr.arguments;
  if (typeof a === 'string') {
    try {
      a = JSON.parse(a);
    } catch {
      a = { input: a };
    }
  }
  if (!a || typeof a !== 'object') a = {};
  const ev = { ...base, k: 't', name, act: actOf(name) };
  const file = a.path || a.file_path || a.filePath;
  switch (name) {
    case 'str_replace':
    case 'edit':
    case 'str_replace_editor':
      if (name === 'str_replace_editor' && a.command === 'view') {
        ev.act = 'read';
        break;
      }
      if (name === 'str_replace_editor' && a.command === 'create') {
        ev.act = 'write';
        ev.file = file;
        ev.add = countLines(a.file_text);
        ev.edit = 1;
        break;
      }
      ev.file = file;
      ev.add = countLines(a.new_str !== undefined ? a.new_str : a.new_string);
      ev.del = countLines(a.old_str !== undefined ? a.old_str : a.old_string);
      ev.edit = 1;
      break;
    case 'create':
    case 'write':
    case 'write_file':
      ev.file = file;
      ev.add = countLines(a.file_text !== undefined ? a.file_text : a.content);
      ev.edit = 1;
      break;
    case 'insert':
      ev.file = file;
      ev.add = countLines(a.new_str || a.insert_text);
      ev.edit = 1;
      break;
    case 'apply_patch': {
      const ps = parsePatch(typeof a.input === 'string' ? a.input : a.patch);
      if (ps.length) return ps.map((p) => ({ ...ev, act: p.kind === 'Add' ? 'write' : 'edit', file: p.file, add: p.add, del: p.del, edit: 1 }));
      break;
    }
    case 'bash':
    case 'powershell':
    case 'shell':
      ev.cmd = typeof a.command === 'string' ? a.command.trim().slice(0, 80) : '';
      break;
    case 'skill':
      if (a.skill || a.name) ev.name = 'skill:' + String(a.skill || a.name).slice(0, 40);
      break;
  }
  return [ev];
}

export default {
  id: 'copilot',
  name: 'Copilot',
  full: 'GitHub Copilot CLI',

  find(io) {
    const roots = [];
    if (io.env.COPILOT_HOME) roots.push(io.env.COPILOT_HOME);
    roots.push(path.join(io.home, '.copilot'));
    const files = [];
    for (const root of [...new Set(roots)]) {
      const dir = path.join(root, 'session-state');
      if (!exists(dir)) continue;
      for (const d of listDirs(dir)) {
        const st = statOf(path.join(d, 'events.jsonl'));
        if (!st || !st.size) continue;
        st.group = 'copilot'; // 分叉会话可能抄父会话事件，同组才能按 id 去重
        files.push(st);
      }
    }
    return files;
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.ids) {
      st.ids = new Set();
      st.msgs = new Set();
    }
    let sid = path.basename(path.dirname(file.path));
    let cwd = '';
    let model = '';
    let owed = 0; // 已记了用量、还没等到对应回复正文的次数
    const emit = ctx.emit;
    return eachLine(
      file.path,
      (line) => {
        let o;
        try {
          o = JSON.parse(line);
        } catch {
          ctx.bad();
          return;
        }
        const d = o && o.data;
        if (!d || typeof d !== 'object') return;
        if (o.id) {
          const h = h53(String(o.id));
          if (st.ids.has(h)) return;
          st.ids.add(h);
        }
        const type = o.type;
        if (type === 'session.start' || type === 'session.resume') {
          if (d.sessionId) sid = String(d.sessionId);
          const c = d.context && d.context.cwd;
          if (c && !cwd) cwd = c;
          if (d.selectedModel && d.selectedModel !== 'auto') model = cleanModel(d.selectedModel);
          return;
        }
        const t = toMs(o.timestamp);
        if (!t) return;
        const sub = !!(d.parentToolCallId || d.agentId || d.parentAgentId);
        if (type === 'user.message') {
          if (sub) return;
          if (d.source === 'system' || d.source === 'agent') return;
          let text = typeof d.content === 'string' ? d.content : '';
          if (INJECT.test(text)) return;
          text = text.trim();
          const att = Array.isArray(d.attachments) && d.attachments.length;
          if (!text && !att) return;
          emit({ k: 'u', sid, t, text, cwd });
          return;
        }
        if (type === 'session.usage_record') {
          const u = d.usage;
          if (!u || typeof u !== 'object') return;
          const m = cleanModel(u.model || u.responseModel) || model;
          if (m) model = m;
          const cr = u.cacheReadTokens || 0;
          const cw = u.cacheWriteTokens || 0;
          emit({ k: 'a', sid, t, sub, cwd, model: m, in: Math.max(0, (u.inputTokens || 0) - cr - cw), out: u.outputTokens || 0, cr, cw, chars: 0 });
          owed++;
          return;
        }
        if (type === 'assistant.message') {
          const chars = typeof d.content === 'string' ? d.content.length : 0;
          // 回复本身通常已由前面的 usage_record 记了一次，这里只补字数；没有用量记录的老版本就在这里算一次回复
          if (owed > 0) {
            owed--;
            if (chars) emit({ k: 'a', more: true, sid, t, sub, cwd, model: cleanModel(d.model) || model, out: 0, chars });
          } else emit({ k: 'a', sid, t, sub, cwd, model: cleanModel(d.model) || model, in: 0, out: 0, cr: 0, cw: 0, chars });
          if (Array.isArray(d.toolRequests)) {
            for (const tr of d.toolRequests) {
              if (!tr || !tr.name) continue;
              for (const ev of toolEvents(tr, { sid, t, sub, cwd })) emit(ev);
            }
          }
        }
      },
      (line) => {
        for (const p of WANT) if (line.indexOf(p) !== -1) return true;
        return false;
      },
      ctx.bytes
    );
  },
};
