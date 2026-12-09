// Gemini 命令行（gemini-cli）
// 记录位置：~/.gemini/tmp/<项目短名或路径哈希>/chats/session-<本地时间>-<编号前8位>.json|.jsonl
//          GEMINI_CLI_HOME 可改根目录。Windows 已验证；苹果、Linux 同为 ~/.gemini（未验证）。
// 详见内部调查笔记。本读取器处理的坑：
//   1. 两种格式：旧版整个文件是一个 JSON（messages 数组）；新版 .jsonl 第一行是文件头，
//      后面是消息行，夹着 {"$set":{…}} 补丁行；同一 id 的消息可能被重写 → 以最后一次为准
//   2. 新版第一条 user 消息是注入的环境说明（<session_context>…），不是人打的
//   3. 斜杠命令（/model 之类）也会记成 user 消息 → 不算人话
//   4. 同一会话可能出现在两个文件里 → 按 sessionId + 消息 id 去重（所有文件同一组）
//   5. tokens 是每次调用的增量，直接相加；input 含 cached，thoughts 计入输出
//   6. 默认只保留 30 天（sessionRetention），所以往往只有最近的记录
// 工作目录：同级的 .project_root 文件；没有就用 projects.json 按 SHA-256(路径) 反查。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, listDirs, readJSON, walk } from '../node/io.js';

const INJECT = /^\s*(<session_context>|<context>|This is the Gemini CLI\. We are setting up the context|<system-reminder>|<state_snapshot>)/;
// @文件 引用会把文件内容展开进 content，displayContent 才是人打的
const REFS = /\n?--- Content from referenced files ---[\s\S]*?(--- End of content ---|$)/g;

export function userText(m) {
  let text = '';
  let other = false;
  const pick = (c) => {
    if (typeof c === 'string') return c;
    if (!Array.isArray(c)) return '';
    let s = '';
    for (const b of c) {
      if (!b) continue;
      if (typeof b === 'string') s += (s ? '\n' : '') + b;
      else if (typeof b.text === 'string') s += (s ? '\n' : '') + b.text;
      else other = true;
    }
    return s;
  };
  if (m.displayContent !== undefined && m.displayContent !== null) text = pick(m.displayContent);
  if (!text) text = pick(m.content);
  if (INJECT.test(text)) return null;
  text = text.replace(REFS, ' ').trim();
  if (/^\/[\w-]+(\s|$)/.test(text)) return null; // 斜杠命令：/model、/clear … 不算人话
  if (!text && !other) return null;
  return text;
}

function actOf(name) {
  switch (name) {
    case 'read_file':
    case 'read_many_files':
    case 'list_directory':
      return 'read';
    case 'replace':
    case 'edit':
    case 'smart_edit':
      return 'edit';
    case 'write_file':
      return 'write';
    case 'run_shell_command':
      return 'run';
    case 'glob':
    case 'search_file_content':
    case 'grep_search':
    case 'grep':
      return 'search';
    case 'google_web_search':
    case 'web_fetch':
    case 'web_search':
      return 'web';
    case 'write_todos':
      return 'plan';
    case 'save_memory':
    case 'cli_help':
      return 'other';
    case 'codebase_investigator':
    case 'delegate_to_agent':
      return 'agent';
    case 'activate_skill':
      return 'skill';
  }
  if (/browser|chrome|playwright/i.test(name)) return 'browser';
  if (name.includes('__')) return 'mcp';
  return 'other';
}

function toolEvent(tc, base) {
  const name = String(tc.name || '');
  const a = tc.args && typeof tc.args === 'object' ? tc.args : {};
  const ev = { ...base, k: 't', name, act: actOf(name) };
  const t = toMs(tc.timestamp);
  if (t) ev.t = t;
  switch (name) {
    case 'replace':
    case 'edit':
    case 'smart_edit':
      ev.file = a.file_path || a.absolute_path || a.path;
      ev.add = countLines(a.new_string);
      ev.del = countLines(a.old_string);
      ev.edit = 1;
      break;
    case 'write_file':
      ev.file = a.file_path || a.absolute_path || a.path;
      ev.add = countLines(a.content);
      ev.edit = 1;
      break;
    case 'run_shell_command':
      ev.cmd = typeof a.command === 'string' ? a.command.trim().slice(0, 80) : '';
      break;
  }
  return ev;
}

// 项目目录 → 工作目录
function cwdOf(chatsDir, projectHash, ctx) {
  const projDir = path.dirname(chatsDir);
  try {
    const s = fs.readFileSync(path.join(projDir, '.project_root'), 'utf8').trim();
    if (s) return s;
  } catch {}
  const map = ctx.state.projMap;
  if (map && projectHash && map[projectHash]) return map[projectHash];
  return '';
}

export default {
  id: 'gemini',
  name: 'Gemini',
  full: 'Gemini CLI',

  find(io) {
    const roots = [];
    if (io.env.GEMINI_CLI_HOME) roots.push(path.join(io.env.GEMINI_CLI_HOME, '.gemini'));
    roots.push(path.join(io.home, '.gemini'));
    const files = [];
    for (const root of [...new Set(roots)]) {
      const tmp = path.join(root, 'tmp');
      if (!exists(tmp)) continue;
      // 路径哈希 → 路径（老版本目录名就是哈希）
      const proj = readJSON(path.join(root, 'projects.json'), null);
      const paths = proj && proj.projects && typeof proj.projects === 'object' ? Object.keys(proj.projects) : [];
      for (const d of listDirs(tmp)) {
        const chats = path.join(d, 'chats');
        if (!exists(chats)) continue;
        for (const f of walk(chats, { keep: (full, name) => /^session-.*\.jsonl?$/.test(name), maxDepth: 1 })) {
          f.group = 'gemini'; // 文件很少，放一组方便按 sessionId 去重
          f.paths = paths;
          files.push(f);
        }
      }
    }
    return files;
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.seen) {
      st.seen = new Set();
      st.projMap = {};
    }
    if (file.paths && !st.mapped) {
      st.mapped = true;
      for (const p of file.paths) {
        // projects.json 里是小写路径；文件里的哈希是按原大小写算的，两种都试
        for (const v of new Set([p, p.replace(/^([a-z]):/, (m, d) => d.toUpperCase() + ':')])) {
          st.projMap[crypto.createHash('sha256').update(v).digest('hex')] = v;
        }
      }
    }
    let raw;
    try {
      raw = fs.readFileSync(file.path, 'utf8');
    } catch {
      return;
    }
    ctx.bytes(file.size || raw.length);

    let head = null;
    let msgs = [];
    if (file.path.endsWith('.jsonl')) {
      const byId = new Map();
      for (const line of raw.split('\n')) {
        if (line.length < 2) continue;
        let o;
        try {
          o = JSON.parse(line);
        } catch {
          ctx.bad();
          continue;
        }
        if (!o || typeof o !== 'object') continue;
        if (o.$set) {
          if (head && typeof o.$set === 'object') Object.assign(head, o.$set);
          continue;
        }
        if (!head && o.sessionId && !o.type) {
          head = o;
          continue;
        }
        if (!o.type) continue;
        const id = o.id || 'n' + byId.size;
        if (byId.has(id)) byId.delete(id); // 重写过的消息：保留最后一次，位置也挪到最后
        byId.set(id, o);
      }
      msgs = [...byId.values()];
    } else {
      let o;
      try {
        o = JSON.parse(raw);
      } catch {
        ctx.bad();
        return;
      }
      if (!o || typeof o !== 'object') return;
      head = o;
      msgs = Array.isArray(o.messages) ? o.messages : [];
    }
    raw = null;
    if (!head) head = {};
    const sid = String(head.sessionId || path.basename(file.path).replace(/\.jsonl?$/, ''));
    const sub = !!(head.kind && head.kind !== 'main');
    const cwd = cwdOf(path.dirname(file.path), head.projectHash, ctx);
    const emit = ctx.emit;

    for (const m of msgs) {
      if (!m || typeof m !== 'object') continue;
      const t = toMs(m.timestamp);
      if (!t) continue;
      const key = h53(sid + '\u0000' + (m.id || m.timestamp + m.type));
      if (st.seen.has(key)) continue;
      st.seen.add(key);
      if (m.type === 'user') {
        if (sub) continue;
        const text = userText(m);
        if (text === null) continue;
        emit({ k: 'u', sid, t, text, cwd });
      } else if (m.type === 'gemini' || m.type === 'model') {
        const tk = m.tokens || {};
        const cached = tk.cached || 0;
        const input = tk.input || 0;
        const chars = typeof m.content === 'string' ? m.content.length : 0;
        const model = cleanModel(m.model);
        emit({ k: 'a', sid, t, sub, cwd, model, in: Math.max(0, input - cached) + (tk.tool || 0), out: (tk.output || 0) + (tk.thoughts || 0), cr: cached, cw: 0, chars });
        if (Array.isArray(m.toolCalls)) for (const tc of m.toolCalls) if (tc && tc.name) emit(toolEvent(tc, { sid, t, sub, cwd }));
      }
    }
  },
};
