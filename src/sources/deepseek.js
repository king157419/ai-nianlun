// DeepSeek 桌面应用（内部叫 DeepSeek Harness，一个会动手的智能体，不是普通聊天）
// 记录位置：~/.dsh/sessions/<工作目录编码>/session-<id>/session.v4.jsonl.zstd
//   Windows 已验证；苹果、Linux 照同样的 ~/.dsh 写，未验证。
// 格式：zstd 压缩的 JSONL。第一行是会话头（cwd、createdAt、delegationDepth），其余每行 {type, seq, time(毫秒), data}。
// 坑（详见内部调查笔记）：
//   1. 文件是「边写边压」的多帧 zstd，Node 自带解压只解第一帧 → 用 src/node/zstd.js 按帧解。
//   2. user/message 里大半是系统注入（time-context、runtime-context、skill-catalog、tool-jobs、user-approval、
//      model-selection），只有 source.kind === 'user' 才是人说的话；同一条消息还会在 agent/inbox/spliced 里再出现一次，
//      按消息 id 去重，且只认 user/message。
//   3. 模型名只在 assistant/message.data.message.source.model；每一步（step）一条，带自己的 usage，不累计。
//   4. 工具调用有独立的 tool/call 事件，和 assistant/message 里的 tool-call 块是同一批，只数 tool/call。
//   5. 空会话（只有会话头和权限事件）什么也不发，不算会话。
//   6. delegationDepth > 0 的是子代理会话，事件标 sub:true。
//   7. request/header、system/message、tool/result 体积大，在字节层面直接跳过不解码。
//
// DeepSeek 网页版聊天：官方没有数据导出（见内部调研笔记），第三方脚本导出的格式各不相同、没有可靠样本，
// 所以这里不认网页版导出文件。等有了官方导出格式再加。

import fs from 'node:fs';
import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, walk } from '../node/io.js';
import { eachLineOfBuffer } from '../node/lines.js';
import { readZstdAll } from '../node/zstd.js';

const B = (s) => Buffer.from(s);
const SKIP = [B('"type":"request/header"'), B('"type":"system/message"'), B('"type":"tool/result"'), B('"type":"session-log-'), B('"type":"web/deepseek-search-llm-request"'), B('"type":"session/title-llm-request"')];
const KEEP = [B('"type":"session"'), B('"type":"user/message"'), B('"type":"assistant/message"'), B('"type":"tool/call"'), B('"type":"session/title"')];

function want(line) {
  // type 字段总在行首
  const head = line.subarray(0, 64);
  for (const p of SKIP) if (head.indexOf(p) !== -1) return false;
  for (const p of KEEP) if (head.indexOf(p) !== -1) return true;
  return false;
}

function actOf(name) {
  switch (name) {
    case 'read':
    case 'read_image':
      return 'read';
    case 'edit':
      return 'edit';
    case 'write':
      return 'write';
    case 'pwsh':
    case 'bash':
    case 'shell':
    case 'job_output':
    case 'job_kill':
      return 'run';
    case 'grep':
    case 'glob':
    case 'ls':
    case 'load_workspace_dependencies':
      return 'search';
    case 'web_search':
    case 'web_fetch':
      return 'web';
    case 'todo_write':
    case 'create_goal':
    case 'get_goal':
    case 'update_goal':
      return 'plan';
    case 'skill':
      return 'skill';
    case 'delegate':
    case 'spawn_agent':
    case 'agent':
      return 'agent';
  }
  if (/^mcp/i.test(name)) return 'mcp';
  if (/browser|playwright|chrome/i.test(name)) return 'browser';
  return 'other';
}

function userText(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  let s = '';
  for (const b of content) if (b && b.type === 'text' && typeof b.text === 'string') s += (s ? '\n' : '') + b.text;
  return s.trim();
}

export default {
  id: 'deepseek',
  name: 'DeepSeek',
  full: 'DeepSeek 桌面应用',

  find(io) {
    const dir = path.join(io.home, '.dsh', 'sessions');
    if (!exists(dir)) return [];
    return walk(dir, { keep: (full, name) => /^session\.v\d+\.jsonl(\.zstd?)?$/.test(name), maxDepth: 3 });
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.ids) st.ids = new Set();
    let buf;
    if (/\.zstd?$/.test(file.path)) buf = readZstdAll(file.path);
    else {
      try {
        buf = fs.readFileSync(file.path);
      } catch {
        buf = null;
      }
    }
    ctx.bytes(file.size);
    if (!buf) {
      if (buf === null) ctx.bad();
      return;
    }
    const dirSid = path.basename(path.dirname(file.path));
    let sid = dirSid;
    let cwd = '';
    let sub = false;
    let title = '';
    let lastT = 0;
    const emit = ctx.emit;
    eachLineOfBuffer(
      buf,
      (line) => {
        let o;
        try {
          o = JSON.parse(line);
        } catch {
          ctx.bad();
          return;
        }
        const d = o.data || {};
        if (o.type === 'session') {
          if (o.id) sid = String(o.id);
          if (o.cwd) cwd = o.cwd;
          sub = o.delegationDepth > 0;
          return;
        }
        const t = toMs(o.time);
        if (!t) return;
        switch (o.type) {
          case 'user/message': {
            if (sub || !d.source || d.source.kind !== 'user') return;
            if (d.id) {
              const h = h53(sid + d.id);
              if (st.ids.has(h)) return;
              st.ids.add(h);
            }
            lastT = t;
            emit({ k: 'u', sid, t, text: userText(d.content), cwd });
            return;
          }
          case 'assistant/message': {
            const m = d.message || {};
            const model = cleanModel((m.source && m.source.model) || '');
            if (m.id) {
              const h = h53(sid + m.id);
              if (st.ids.has(h)) return;
              st.ids.add(h);
            }
            const u = d.usage || {};
            let chars = 0;
            if (Array.isArray(m.content)) for (const b of m.content) if (b && b.type === 'text' && typeof b.text === 'string') chars += b.text.length;
            lastT = t;
            emit({ k: 'a', sid, t, sub, cwd, model, in: u.inputTokens || 0, out: u.outputTokens || 0, cr: u.cacheReadTokens || 0, cw: u.cacheWriteTokens || 0, chars });
            return;
          }
          case 'tool/call': {
            const name = String(d.name || '');
            if (!name) return;
            if (d.callId) {
              const h = h53(sid + d.callId);
              if (st.ids.has(h)) return;
              st.ids.add(h);
            }
            let a = {};
            if (typeof d.arguments === 'string') {
              try {
                a = JSON.parse(d.arguments) || {};
              } catch {
                a = {};
              }
            } else if (d.arguments && typeof d.arguments === 'object') a = d.arguments;
            const ev = { k: 't', sid, t, sub, cwd, name, act: actOf(name) };
            if (name === 'edit') {
              ev.file = a.file_path || a.path;
              ev.add = countLines(a.new_string);
              ev.del = countLines(a.old_string);
              ev.edit = 1;
            } else if (name === 'write') {
              ev.file = a.file_path || a.path;
              ev.add = countLines(a.content);
              ev.edit = 1;
            } else if (ev.act === 'run' && typeof a.command === 'string') {
              ev.cmd = a.command.slice(0, 80);
            } else if (name === 'skill' && a.name) {
              ev.name = 'skill:' + String(a.name).slice(0, 40);
            }
            lastT = t;
            emit(ev);
            return;
          }
          case 'session/title': {
            if (typeof d.title === 'string' && d.title.trim()) {
              title = d.title.trim();
            }
            return;
          }
        }
      },
      want
    );
    // 标题可能有好几条（先用首句截断，再换成模型起的），取最后一条；会话里真有动静才发
    if (title && lastT && !sub) emit({ k: 's', sid, t: lastT, title, cwd, force: true });
  },
};
