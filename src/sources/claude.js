// Claude Code（命令行和桌面版共用一套记录）
// 记录位置：~/.claude/projects/<项目>/<会话>.jsonl，子代理在 <会话>/subagents/ 下。
// 三个大坑（详见内部调查笔记）：
//   1. 同一条回复拆成多行，每行都带整份用量 → 按 message.id 只算一次
//   2. 续接会话会把旧消息整段抄进新文件 → 按 uuid 去重
//   3. 九成的 user 行是工具结果，不是人打的字

import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, walk } from '../node/io.js';
import { eachLine } from '../node/lines.js';

const B = (s) => Buffer.from(s);
const P_ASSIST = B('"type":"assistant"');
const P_USER = B('"type":"user"');
const P_TOOLRES = B('"toolUseResult":');
const P_TOOLRES2 = B('"type":"tool_result"');
const P_TITLE1 = B('"type":"ai-title"');
const P_TITLE2 = B('"type":"custom-title"');

// 这些开头的「用户消息」其实是系统包装
const WRAPPED = /^\s*(<(local-command|command-name|command-message|system-reminder|task-notification|bash-input|bash-stdout|bash-stderr|user-prompt-submit-hook|side-sessions-event|ci-monitor-event)|\[Request interrupted|Caveat: The messages below|This session is being continued)/;
const STRIP = /<(system-reminder|ide_opened_file|ide_selection|ide_diagnostics|pasted_content[^>]*|attached_file[^>]*)>[\s\S]*?<\/\1>|<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g;

function want(line) {
  if (line.length < 40) return false;
  // 类型字段总在行首或行尾附近，但位置不固定，只能整行找；Buffer.indexOf 是原生实现，够快
  if (line.indexOf(P_ASSIST) !== -1) return true;
  if (line.indexOf(P_USER) !== -1) {
    if (line.indexOf(P_TOOLRES) !== -1 || line.indexOf(P_TOOLRES2) !== -1) return false;
    return true;
  }
  if (line.length < 4096 && (line.indexOf(P_TITLE1) !== -1 || line.indexOf(P_TITLE2) !== -1)) return true;
  return false;
}

function actOf(name) {
  switch (name) {
    case 'Read':
    case 'NotebookRead':
      return 'read';
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return 'edit';
    case 'Write':
      return 'write';
    case 'Bash':
    case 'PowerShell':
    case 'BashOutput':
      return 'run';
    case 'Grep':
    case 'Glob':
    case 'LS':
    case 'ToolSearch':
      return 'search';
    case 'WebSearch':
    case 'WebFetch':
      return 'web';
    case 'Agent':
    case 'Task':
    case 'Workflow':
    case 'SendMessage':
      return 'agent';
    case 'TodoWrite':
    case 'ExitPlanMode':
    case 'EnterPlanMode':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'plan';
    case 'Skill':
      return 'skill';
  }
  if (name.startsWith('mcp__')) {
    if (/browser|chrome|playwright|computer/i.test(name)) return 'browser';
    if (/search|tavily|fetch|web/i.test(name)) return 'web';
    return 'mcp';
  }
  return 'other';
}

function humanText(o) {
  if (o.isMeta || o.isCompactSummary || o.isSidechain || o.toolUseResult) return null;
  if (o.origin && o.origin.kind && o.origin.kind !== 'human') return null;
  const c = o.message && o.message.content;
  let text = '';
  let hasOther = false;
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c)) {
    for (const b of c) {
      if (!b) continue;
      if (b.type === 'tool_result') return null;
      if (b.type === 'text' && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
      else hasOther = true;
    }
  } else return null;
  if (WRAPPED.test(text)) return null;
  text = text.replace(STRIP, ' ').trim();
  if (!text && !hasOther) return null;
  return text;
}

export default {
  id: 'claude',
  name: 'Claude',
  full: 'Claude Code',

  find(io) {
    const roots = [];
    if (io.env.CLAUDE_CONFIG_DIR) roots.push(io.env.CLAUDE_CONFIG_DIR);
    roots.push(path.join(io.home, '.claude'), path.join(io.appData, 'claude'));
    const files = [];
    const seen = new Set();
    for (const root of roots) {
      const dir = path.join(root, 'projects');
      if (!exists(dir) || seen.has(dir)) continue;
      seen.add(dir);
      for (const f of walk(dir, { keep: (full, name) => name.endsWith('.jsonl'), skipDir: (n) => n === 'tool-results' || n === 'memory' })) {
        const rel = path.relative(dir, f.path);
        f.group = rel.split(path.sep)[0]; // 同一个项目目录交给同一个进程，去重才不会漏
        f.sub = /[\\/]subagents[\\/]/.test(rel);
        files.push(f);
      }
      const hist = path.join(root, 'history.jsonl');
      if (exists(hist)) this._history = hist;
    }
    return files;
  },

  // state 在同一个进程里跨文件保留，用来去重
  parse(file, ctx) {
    const st = ctx.state;
    if (!st.uuids) {
      st.uuids = new Set();
      st.msgs = new Map();
    }
    const fileSid = path.basename(file.path, '.jsonl');
    let cwd = '';
    let lastT = 0;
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
        const type = o.type;
        if (type === 'ai-title' || type === 'custom-title') {
          const title = o.customTitle || o.aiTitle;
          if (title && lastT && !file.sub) emit({ k: 's', sid: o.sessionId || fileSid, t: lastT, title, force: type === 'custom-title' });
          return;
        }
        if (type !== 'user' && type !== 'assistant') return;
        const t = toMs(o.timestamp);
        if (!t) return;
        if (o.uuid) {
          const h = h53(o.uuid);
          if (st.uuids.has(h)) return;
          st.uuids.add(h);
        }
        lastT = t;
        if (!cwd && o.cwd) cwd = o.cwd;
        const sub = file.sub || o.isSidechain === true;
        const sid = sub ? o.sessionId || fileSid : fileSid;

        if (type === 'user') {
          if (sub) return;
          const text = humanText(o);
          if (text === null) return;
          emit({ k: 'u', sid, t, text, cwd });
          return;
        }

        const m = o.message;
        if (!m || typeof m !== 'object') return;
        const model = cleanModel(m.model);
        if (!model) return; // 客户端合成的占位消息
        const id = m.id || o.requestId;
        const u = m.usage || {};
        const out = u.output_tokens || 0;
        // 缓存写分 5 分钟档和 1 小时档，1 小时档贵（CC Switch 按 1.6 倍算），单独记下
        const cw = u.cache_creation_input_tokens || 0;
        const cw1h = Math.min(cw, (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0);
        let chars = 0;
        if (Array.isArray(m.content)) {
          for (const b of m.content) {
            if (!b) continue;
            if (b.type === 'text' && b.text) chars += b.text.length;
            else if (b.type === 'tool_use') {
              const inp = b.input || {};
              const ev = { k: 't', sid, t, sub, cwd, name: b.name || '', act: actOf(b.name || '') };
              switch (b.name) {
                case 'Edit':
                  ev.file = inp.file_path;
                  ev.add = countLines(inp.new_string);
                  ev.del = countLines(inp.old_string);
                  ev.edit = 1;
                  break;
                case 'MultiEdit':
                  ev.file = inp.file_path;
                  ev.edit = 1;
                  if (Array.isArray(inp.edits)) {
                    ev.add = 0;
                    ev.del = 0;
                    for (const e of inp.edits) {
                      ev.add += countLines(e && e.new_string);
                      ev.del += countLines(e && e.old_string);
                    }
                  }
                  break;
                case 'Write':
                  ev.file = inp.file_path;
                  ev.add = countLines(inp.content);
                  ev.edit = 1;
                  break;
                case 'NotebookEdit':
                  ev.file = inp.notebook_path;
                  ev.add = countLines(inp.new_source);
                  ev.edit = 1;
                  break;
                case 'Bash':
                case 'PowerShell':
                  ev.cmd = typeof inp.command === 'string' ? inp.command.slice(0, 80) : '';
                  break;
                case 'Skill':
                  if (inp.skill) ev.name = 'Skill:' + String(inp.skill).slice(0, 40);
                  break;
              }
              emit(ev);
            }
          }
        }
        if (id) {
          const prev = st.msgs.get(id);
          if (prev === undefined) {
            st.msgs.set(id, out);
            emit({ k: 'a', sid, t, sub, cwd, model, in: u.input_tokens || 0, out, cr: u.cache_read_input_tokens || 0, cw, cw1h, chars });
          } else {
            const extra = out > prev ? out - prev : 0;
            if (extra) st.msgs.set(id, out);
            if (extra || chars) emit({ k: 'a', more: true, sid, t, sub, cwd, model, out: extra, chars });
          }
        } else {
          emit({ k: 'a', sid, t, sub, cwd, model, in: u.input_tokens || 0, out, cr: u.cache_read_input_tokens || 0, cw, cw1h, chars });
        }
      },
      want,
      ctx.bytes
    );
  },

  // 详细记录默认只留 30 天。更早的月份，用「输入历史」把你说过的话找回来（没有 AI 的回复和用量）。
  after(shard, ctx) {
    if (!this._history) return;
    const cutoff = shard.ever.t0 || Infinity;
    let filled = 0;
    eachLine(this._history, (line) => {
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        return;
      }
      const t = toMs(o.timestamp);
      if (!t || t >= cutoff) return;
      const text = typeof o.display === 'string' ? o.display : '';
      if (!text || text.startsWith('/')) return;
      const day = new Date(t).toISOString().slice(0, 10);
      // hist：这条是从输入历史找回来的（那天的回复、动手都没了），最忙那天据此不写忙了几小时
      ctx.emit({ k: 'u', sid: o.sessionId || 'hist-' + day + '-' + (o.project || ''), t, text, cwd: o.project || '', hist: 1 });
      filled++;
    });
    if (filled && cutoff !== Infinity) shard.notes.push({ kind: 'trimmed', before: cutoff, filled });
  },
};
