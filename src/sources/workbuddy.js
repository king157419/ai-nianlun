// WorkBuddy（腾讯的桌面智能体）；CodeBuddy 和它同一个内核、同一套记录，一并归到这一家。
// 记录位置：
//   ~/.workbuddy/projects/<工作目录编码>/<会话id>.jsonl              主会话（Windows 已验证）
//   ~/.workbuddy/projects/<…>/<会话id>/subagents/agent-<id>.jsonl    子代理（Windows 已验证）
//   ~/.codebuddy/projects/…                                          CodeBuddy，同构，未验证（本机没有）
//   苹果、Linux 照同样的家目录路径写，未验证。
//   ~/.workbuddy/workbuddy.db 只有会话索引，这里只拿来补标题。
// 每行一个 JSON，timestamp 是毫秒。
// 坑（详见内部调查笔记）：
//   1. role=user 的 message 大半不是人说的：任务完成通知（isMeta）、压缩摘要（isSummary）、系统提醒。
//      只认 providerData.startsNewUserRequest === true 的那条，正文取 <user_query> 里面的部分；
//      同一个 conversationRequestId 只算一句。
//   2. 一次模型调用（providerData.messageId 相同）会拆成 reasoning、message、function_call 好几行，
//      用量 rawUsage 挂在其中某几行上（多数在 function_call 行），每行都是同一份 → 按 messageId 合成一次回复。
//      调查文档说「令牌基本没有」，实测本机 521 步每步都有 rawUsage，只是不在 message 行上。
//   3. rawUsage 是 OpenAI 写法：prompt_tokens 含缓存命中，要拆成新输入 + 缓存读。
//   4. sessions.model（如 hy4free）只是会话选定的主模型，以每步的 providerData.model 为准。
//   5. 积分（credit-usage）不是令牌，不算。
//   6. 断网、限流、被用户打断时，客户端会写一条没有模型名、带 skipRun/error 的 assistant 占位消息，不算回复。

import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, walk } from '../node/io.js';
import { eachLine } from '../node/lines.js';
import { withDB } from '../node/sqlite.js';

const B = (s) => Buffer.from(s);
const P_RESULT = B('"type":"function_call_result"');
const P_SNAP = B('"type":"file-history-snapshot"');
const P_META = B('"type":"session-meta"');

function want(line) {
  const head = line.subarray(0, 200);
  if (head.indexOf(P_SNAP) !== -1 || head.indexOf(P_META) !== -1) return false;
  // function_call_result 的 type 不一定在行首附近，但它的体积大，值得整行找一次
  if (line.indexOf(P_RESULT) !== -1) return false;
  return true;
}

function actOf(name) {
  switch (name) {
    case 'Read':
    case 'ViewImage':
    case 'ReadMediaFile':
      return 'read';
    case 'Edit':
    case 'MultiEdit':
      return 'edit';
    case 'Write':
      return 'write';
    case 'Bash':
    case 'PowerShell':
    case 'TaskOutput':
    case 'KillShell':
      return 'run';
    case 'Grep':
    case 'Glob':
    case 'LS':
    case 'ToolSearch':
      return 'search';
    case 'WebFetch':
    case 'WebSearch':
      return 'web';
    case 'Agent':
    case 'Task':
      return 'agent';
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TodoWrite':
      return 'plan';
    case 'Skill':
      return 'skill';
  }
  if (name.startsWith('mcp__')) {
    if (/browser|chrome|playwright|computer/i.test(name)) return 'browser';
    if (/search|fetch|web/i.test(name)) return 'web';
    return 'mcp';
  }
  return 'other';
}

const TAGS = /<(system-reminder|user_info|identity_context|product_identity|project_context|project_layout|connector-status|current_time|craft_mode|task-notification|cb_summary)[^>]*>[\s\S]*?<\/\1>/g;

function humanText(content) {
  let s = '';
  if (typeof content === 'string') s = content;
  else if (Array.isArray(content)) for (const b of content) if (b && typeof b.text === 'string') s += (s ? '\n' : '') + b.text;
  const m = /<user_query>([\s\S]*?)<\/user_query>/.exec(s);
  if (m) return m[1].trim();
  return s.replace(TAGS, ' ').trim();
}

function tokensOf(u) {
  if (!u || typeof u !== 'object') return null;
  const prompt = u.prompt_tokens || u.input_tokens || 0;
  const det = u.prompt_tokens_details || {};
  const cr = u.prompt_cache_hit_tokens || u.cache_read_input_tokens || det.cached_tokens || u.cached_tokens || 0;
  const cw = u.cache_creation_input_tokens || u.prompt_cache_write_tokens || 0;
  let inp = u.prompt_cache_miss_tokens != null ? u.prompt_cache_miss_tokens : prompt - cr;
  if (inp < 0) inp = 0;
  return { in: inp, out: u.completion_tokens || u.output_tokens || 0, cr, cw };
}

function readTitles(file) {
  const out = {};
  withDB(file, (db) => {
    if (!db.has('sessions')) return;
    for (const r of db.all('select * from sessions')) {
      if (!r || !r.id || r.deleted_at) continue;
      const custom = typeof r.custom_title === 'string' && r.custom_title.trim();
      const title = custom || (typeof r.title === 'string' && r.title.trim());
      if (title) out[r.id] = { title, force: !!custom };
    }
  });
  return out;
}

export default {
  id: 'workbuddy',
  name: 'WorkBuddy',
  full: 'WorkBuddy / CodeBuddy',

  find(io) {
    const files = [];
    for (const name of ['.workbuddy', '.codebuddy']) {
      const root = path.join(io.home, name);
      const dir = path.join(root, 'projects');
      if (!exists(dir)) continue;
      const db = path.join(root, name.slice(1) + '.db');
      const titles = exists(db) ? readTitles(db) : {};
      for (const f of walk(dir, { keep: (full, n) => n.endsWith('.jsonl'), skipDir: (n) => n === 'tool-results' || n === 'file-history', maxDepth: 4 })) {
        const rel = path.relative(dir, f.path).split(path.sep);
        // 主会话：<项目>/<会话>.jsonl；子代理：<项目>/<会话>/subagents/agent-x.jsonl
        if (rel.length === 2) {
          f.sid = path.basename(f.path, '.jsonl');
        } else if (rel.length === 4 && rel[2] === 'subagents') {
          f.sid = rel[1];
          f.sub = true;
        } else continue;
        f.group = name + ':' + f.sid;
        const t = titles[f.sid];
        if (t && !f.sub) {
          f.title = t.title;
          f.titleForce = t.force;
        }
        files.push(f);
      }
    }
    return files;
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.seen) st.seen = new Set();
    const sid = file.sid || path.basename(file.path, '.jsonl');
    const sub = !!file.sub;
    const steps = new Map(); // messageId → 合成中的回复
    const order = [];
    let cwd = '';
    let lastT = 0;
    let aiTitle = '';
    const emit = ctx.emit;
    const once = (key) => {
      const h = h53(sid + '\u0000' + key);
      if (st.seen.has(h)) return false;
      st.seen.add(h);
      return true;
    };

    const ok = eachLine(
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
        const t = toMs(o.timestamp);
        if (!t) return;
        if (!cwd && o.cwd) cwd = o.cwd;
        const pd = o.providerData || {};

        if (type === 'ai-title') {
          if (typeof o.aiTitle === 'string' && o.aiTitle.trim()) aiTitle = o.aiTitle.trim();
          return;
        }

        if (type === 'message' && o.role === 'user') {
          if (sub || pd.isMeta || pd.isSummary || pd.isCompacted || pd.isCompactInternal || pd.skipRun) return;
          const text = humanText(o.content);
          const starts = pd.startsNewUserRequest;
          if (starts === false) return;
          if (starts !== true && !/<user_query>/.test(JSON.stringify(o.content || ''))) return;
          if (!once('u:' + (pd.conversationRequestId || o.id || t))) return;
          lastT = Math.max(lastT, t);
          emit({ k: 'u', sid, t, text, cwd });
          return;
        }

        if (type !== 'message' && type !== 'reasoning' && type !== 'function_call') return;
        // 客户端自己写的报错占位（断网、限流、被打断），不是模型的回复
        if (type === 'message' && (pd.skipRun || pd.error) && !pd.model) return;
        const mid = pd.messageId || o.id;
        if (!mid) return;
        let s = steps.get(mid);
        if (!s) {
          s = { t, model: '', tok: null, chars: 0 };
          steps.set(mid, s);
          order.push(mid);
        }
        if (t < s.t) s.t = t;
        if (!s.model && pd.model) s.model = cleanModel(pd.model);
        if (!s.tok) s.tok = tokensOf(pd.rawUsage || pd.usage || o.rawUsage || o.usage);
        lastT = Math.max(lastT, t);

        if (type === 'message' && o.role === 'assistant' && Array.isArray(o.content)) {
          for (const b of o.content) if (b && (b.type === 'output_text' || b.type === 'text') && typeof b.text === 'string') s.chars += b.text.length;
          return;
        }
        if (type === 'function_call') {
          const name = String(o.name || '');
          if (!name || !once('t:' + (o.callId || o.id))) return;
          let a = {};
          if (typeof o.arguments === 'string') {
            try {
              a = JSON.parse(o.arguments) || {};
            } catch {
              a = {};
            }
          } else if (o.arguments && typeof o.arguments === 'object') a = o.arguments;
          const ev = { k: 't', sid, t, sub, cwd, name, act: actOf(name) };
          if (name === 'Edit') {
            ev.file = a.file_path;
            ev.add = countLines(a.new_string);
            ev.del = countLines(a.old_string);
            ev.edit = 1;
          } else if (name === 'Write') {
            ev.file = a.file_path;
            ev.add = countLines(a.content);
            ev.edit = 1;
          } else if (name === 'Bash' || name === 'PowerShell') {
            ev.cmd = typeof a.command === 'string' ? a.command.slice(0, 80) : '';
          }
          emit(ev);
        }
      },
      want,
      ctx.bytes
    );
    if (!ok) return;

    for (const mid of order) {
      const s = steps.get(mid);
      if (!once('a:' + mid)) continue;
      const k = s.tok || { in: 0, out: 0, cr: 0, cw: 0 };
      emit({ k: 'a', sid, t: s.t, sub, cwd, model: s.model, in: k.in, out: k.out, cr: k.cr, cw: k.cw, chars: s.chars });
    }
    if (!sub && lastT) {
      const title = file.titleForce ? file.title : aiTitle || file.title;
      if (title) emit({ k: 's', sid, t: lastT, title, cwd, force: !!file.titleForce });
    }
  },
};
