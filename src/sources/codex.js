// OpenAI Codex（命令行、桌面版、VS Code 插件共用一套记录）
// 记录位置：~/.codex/sessions/年/月/日/rollout-<本地时间>-<编号>.jsonl（新版明文）或 .jsonl.zst（旧版压缩），
//          ~/.codex/archived_sessions/ 下是归档的，格式相同。CODEX_HOME 可改根目录。
//          Windows 已验证；苹果、Linux 同为 ~/.codex（未验证）。
// 详见内部调查笔记。本读取器处理的坑：
//   1. 令牌怎么记账：照抄 CC Switch（MIT，github.com/farion1231/cc-switch，提交 39f1059d，
//      src-tauri/src/services/session_usage_codex.rs 的 parse_codex_file_with_index）——
//      每次调用优先用 last_token_usage（这一次的精确用量）；没有它才拿 total_token_usage（累计值）减上一次的最高值；
//      同一条 token_count 会重复发（限额刷新时换个 limit_id 再发一遍）→ 和上一条、或同一 limit_id 的上一条
//      「累计 + 本次」一模一样就算重复，不记。input_tokens 里含缓存读写，记账时拆开：新输入 = 输入 − 缓存读 − 缓存写。
//      远程压缩时这次用量只写在 token_usage_record 里，紧跟着的 token_count 本次为 0 → 用记录里的数补记一次。
//      （0.1.3 及以前是只拿累计值取差：限额刷新时累计值不涨的那次、压缩那次、续写文件第一次都会漏。）
//   2. 分叉/子代理文件开头复制了父会话记录（ordinal < subagent_history_start_ordinal 的行）→ 整段跳过；
//      但旧版 Codex（约 0.146–0.166）在这个字段里写的是文件末尾之后的序号，整个文件都是子代理自己的记录 →
//      文件里没有任何行的 ordinal 达到这个数时，不当作有抄来的部分（以前把这种文件整个丢了）
//   3. 一个会话恢复后会续写到新文件：新文件第一行 session_meta 的 id 是原会话的 id，累计值接着原来的涨
//      → 会话编号用 session_meta 里的 id；有 last_token_usage 时第一次调用照常记；
//      只有累计值、又看不到前一段时，起点取第一条累计值（这一次宁可少算；CC Switch 会去读前一段文件找起点）
//   4. 子代理（source 是对象 / thread_source=subagent）、自动审批（guardian_review）、
//      程序化调用（source=exec 或 originator=codex_exec）都不是人在聊 → 全部标 sub:true
//   5. 「用户消息」里混着系统注入（AGENTS.md、环境说明、打断提示、定时任务、代码审查模板…）→ 只认
//      item_completed 里的 UserMessage，再剥掉桌面版拼在前面的附件/浏览器上下文
//   6. 新版「代码模式」的 exec 是个外壳，里面再调 exec_command / apply_patch → 以执行条目为准，
//      外壳里没有执行条目时才按 JS 代码里的 tools.xxx 调用补记
// 会话标题来自 state_5.sqlite 的 threads 表（只读副本），只补给已经出现的人聊会话。

import fs from 'node:fs';
import path from 'node:path';
import { cleanModel, countLines } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, walk } from '../node/io.js';
import { eachLineOfBuffer, readZstd } from '../node/lines.js';
import { withDB } from '../node/sqlite.js';

const B = (s) => Buffer.from(s);
const P_META = B('"type":"session_meta"');
const P_TURN = B('"type":"turn_context"');
const P_TOKEN = B('"type":"token_count"');
const P_INFO_NULL = B('"info":null');
const P_REC = B('"type":"token_usage_record"');
const P_SETTINGS = B('"type":"thread_settings_applied"');
const P_ITEM = B('"type":"item_completed"');
const P_REASON_ITEM = B('"type":"Reasoning"');
const P_FCALL = B('"type":"function_call"');
const P_CCALL = B('"type":"custom_tool_call"');
const P_WEB = B('"type":"web_search_call"');
const P_IMG = B('"type":"image_generation_call"');
const P_TSEARCH = B('"type":"tool_search_call"');
const P_RESP = B('"type":"response_item"');
const P_OUT = B('_output"');
const ORD = /"ordinal":(\d+)/;

// 系统注入的「用户消息」开头
const INJECT = /^\s*(# AGENTS\.md instructions|<environment_context>|<turn_aborted>|<heartbeat>|<session_context>|<user_instructions>|<external_codex_apps|<subagent_|<automation|<task_notification|## Code review guidelines|# Review findings|The following is the Codex agent|<permissions instructions>|<collaboration_mode>)/;
const REQUEST = /(?:^|\n)\s*## My request(?: for Codex)?:[ \t]*\n?/;
const STRIP = /<(in-app-browser-context|ide_context|environment_context)[^>]*>[\s\S]*?<\/\1>/g;
const UNWRAP = /<\/?send_user_message_question_reply>/g;

export function humanText(content) {
  if (!Array.isArray(content)) return null;
  let text = '';
  let other = false;
  for (const b of content) {
    if (!b) continue;
    if ((b.type === 'text' || b.type === 'Text' || b.type === 'input_text') && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
    else other = true;
  }
  if (INJECT.test(text)) return null;
  const m = REQUEST.exec(text);
  if (m) text = text.slice(m.index + m[0].length); // 桌面版把附件清单、浏览器状态、编辑器上下文拼在前面
  else if (/^\s*# (Files mentioned by the user|In app browser|Context from my IDE setup)/.test(text)) text = '';
  text = text.replace(STRIP, ' ').replace(UNWRAP, '').trim();
  if (!text && !other) return null;
  return text;
}

// 补丁文本（*** Begin Patch … *** End Patch）→ 每个文件的增删行数
export function parsePatch(s) {
  const out = [];
  if (typeof s !== 'string') return out;
  let cur = null;
  for (const line of s.split('\n')) {
    const m = /^\*\*\* (Add|Update|Delete) File: (.+?)\s*$/.exec(line);
    if (m) {
      cur = { file: m[2], kind: m[1], add: 0, del: 0 };
      out.push(cur);
      continue;
    }
    if (!cur || line.startsWith('***') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) cur.add++;
    else if (line.startsWith('-')) cur.del++;
  }
  return out;
}

function diffCount(v) {
  const r = { add: 0, del: 0 };
  if (!v) return r;
  if (v.type === 'add') {
    const d = typeof v.content === 'string' ? v.content : v.unified_diff;
    if (typeof d === 'string' && /^\+/m.test(d) && /^@@/m.test(d)) {
      for (const l of d.split('\n')) if (l.startsWith('+') && !l.startsWith('+++')) r.add++;
    } else r.add = countLines(d);
    return r;
  }
  if (v.type === 'delete') {
    r.del = countLines(typeof v.content === 'string' ? v.content : '');
    return r;
  }
  const d = v.unified_diff;
  if (typeof d !== 'string') return r;
  for (const l of d.split('\n')) {
    if (l.startsWith('+') && !l.startsWith('+++')) r.add++;
    else if (l.startsWith('-') && !l.startsWith('---')) r.del++;
  }
  return r;
}

function actOf(name) {
  switch (name) {
    case 'shell_command':
    case 'exec_command':
    case 'shell':
    case 'local_shell':
    case 'write_stdin':
    case 'js':
    case 'run':
    case 'exec':
      return 'run';
    case 'apply_patch':
      return 'edit';
    case 'view_image':
    case 'read_thread_terminal':
      return 'read';
    case 'web_search':
    case 'web__run':
    case 'tavily_search':
    case 'tavily_extract':
      return 'web';
    case 'spawn_agent':
    case 'send_message':
    case 'send_input':
    case 'wait':
    case 'wait_agent':
    case 'followup_task':
    case 'list_agents':
    case 'close_agent':
    case 'interrupt_agent':
      return 'agent';
    case 'update_plan':
      return 'plan';
    case 'imagegen':
    case 'image_gen__imagegen':
    case 'image_generation':
      return 'image';
    case 'tool_search':
    case 'ast_grep_search':
      return 'search';
  }
  if (/^lsp_/.test(name)) return 'search';
  if (name.startsWith('mcp__') || name.startsWith('_')) {
    if (/browser|chrome|playwright|computer/i.test(name)) return 'browser';
    if (/search|tavily|fetch|web/i.test(name)) return 'web';
    return 'mcp';
  }
  return 'other';
}

function cmdOf(v) {
  if (Array.isArray(v)) {
    // ["powershell.exe","-Command","脚本"] / ["bash","-lc","脚本"] → 只要脚本
    if (v.length >= 3 && /(^|[\\/])(powershell|pwsh|bash|sh|zsh|cmd)(\.exe)?$/i.test(String(v[0]))) v = v[v.length - 1];
    else v = v.join(' ');
  }
  return typeof v === 'string' ? v.trim().slice(0, 80) : '';
}

function parseArgs(s) {
  if (s && typeof s === 'object') return s;
  if (typeof s !== 'string' || s.length > 200000) return {};
  try {
    return JSON.parse(s) || {};
  } catch {
    return {};
  }
}

// 代码模式 exec 的 JS 里调用了哪些工具
function innerCalls(js) {
  const out = [];
  if (typeof js !== 'string') return out;
  const re = /tools\.([A-Za-z_][\w]*)\s*\(/g;
  let m;
  while ((m = re.exec(js))) {
    const ev = { name: m[1] };
    if (m[1] === 'exec_command') {
      const c = /^\s*\{\s*cmd\s*:\s*("(?:[^"\\]|\\.)*")/.exec(js.slice(re.lastIndex, re.lastIndex + 2000));
      if (c) {
        try {
          ev.cmd = JSON.parse(c[1]).slice(0, 80);
        } catch {}
      }
    }
    out.push(ev);
  }
  return out;
}

function isProgram(meta) {
  const src = meta.source;
  if (src && typeof src === 'object') return true; // 子代理、guardian
  if (meta.thread_source && meta.thread_source !== 'user') return true;
  if (src === 'exec' || meta.originator === 'codex_exec') return true;
  return false;
}

// ---- 令牌记账（照 CC Switch session_usage_codex.rs：parse_cumulative_tokens / parse_signature_counters / delta_from_usage）----
const USAGE_KEYS = ['input_tokens', 'cached_input_tokens', 'cache_read_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens'];
const u64 = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export function usageOf(u) {
  if (!isObj(u) || !USAGE_KEYS.some((k) => k in u)) return null;
  return {
    input: u64(u.input_tokens) || 0,
    cached: (u64(u.cached_input_tokens) ?? u64(u.cache_read_input_tokens)) || 0,
    cw: u64(u.cache_write_input_tokens) || 0,
    output: u64(u.output_tokens) || 0,
  };
}
// 「累计 + 本次」的指纹：两条 token_count 指纹一样就是同一次调用重复发
function sigPart(u) {
  if (!isObj(u)) return '-';
  return [u64(u.input_tokens), u64(u.cached_input_tokens) ?? u64(u.cache_read_input_tokens), u64(u.output_tokens), u64(u.reasoning_output_tokens), u64(u.total_tokens)].join(',');
}
const zero4 = (u) => !u.input && !u.cached && !u.cw && !u.output;
const same4 = (a, b) => a.input === b.input && a.cached === b.cached && a.cw === b.cw && a.output === b.output;
// 缓存读、缓存写都是 input 的一部分，且互不重叠
function clampUsage(d) {
  const cached = Math.min(d.cached, d.input);
  return { input: d.input, cached, cw: Math.min(d.cw, d.input - cached), output: d.output };
}
// 文件最后一行的 ordinal（判断 subagent_history_start_ordinal 是否真的落在文件里）
function lastOrdinal(buf) {
  let end = buf.length;
  while (end > 0) {
    const nl = buf.lastIndexOf(10, end - 1);
    const line = buf.subarray(nl + 1, end);
    if (line.length > 1) {
      const m = ORD.exec(line.subarray(0, 200).toString('latin1'));
      return m ? +m[1] : -1;
    }
    end = nl;
    if (nl < 0) break;
  }
  return -1;
}

// ---- 分叉/子代理文件开头抄来的父会话令牌记录（照 CC Switch 的 resolve_parent_signatures + matching_replay_prefix）----
// 旧版 Codex（如 0.122）分叉时把父会话的 token_count 原样抄进新文件，时间戳改成分叉那一刻，
// 也不写 subagent_history_start_ordinal；每条都带着当时那次调用的 last_token_usage，不剔掉就会把父会话再算一遍。
// 做法：读父会话文件（同一编号的所有分段），取分叉时刻以前的每条 token_count 指纹；
// 子文件开头的 token_count 依次能在父会话里按顺序找到同样指纹的，就是抄来的。
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const RE_TAIL = new RegExp('(' + UUID + ')\\.jsonl(\\.zst)?$', 'i');
const RE_LEAD = new RegExp('(' + UUID + ')_' + UUID + '\\.jsonl(\\.zst)?$', 'i');
const indexes = new Map(); // 根目录 → Map(会话编号 → [文件])
const timelines = new Map(); // 文件 → [{t, sig}]
function rootOf(file) {
  const parts = file.split(/[\\/]/);
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i] === 'sessions' || parts[i] === 'archived_sessions') return parts.slice(0, i).join(path.sep);
  return null;
}
function rolloutIndex(root) {
  let idx = indexes.get(root);
  if (idx) return idx;
  idx = new Map();
  for (const sub of ['sessions', 'archived_sessions']) {
    const dir = path.join(root, sub);
    if (!exists(dir)) continue;
    for (const f of walk(dir, { keep: (full, name) => /^rollout-.*\.jsonl(\.zst)?$/.test(name), maxDepth: 5 })) {
      for (const re of [RE_TAIL, RE_LEAD]) {
        const m = re.exec(f.path);
        if (!m) continue;
        const k = m[1].toLowerCase();
        if (!idx.has(k)) idx.set(k, []);
        idx.get(k).push(f.path);
      }
    }
  }
  indexes.set(root, idx);
  return idx;
}
function readBuf(file) {
  try {
    return file.endsWith('.zst') ? readZstd(file) : fs.readFileSync(file);
  } catch {
    return null;
  }
}
// 一个文件里每条 token_count 的 {t, sig, line}；line 是第几行（只数长度 > 1 的行，和 eachLineOfBuffer 一致）
function tokenTimeline(buf) {
  const out = [];
  let line = 0;
  eachLineOfBuffer(buf, (s) => {
    let o;
    try {
      o = JSON.parse(s);
    } catch {
      return;
    }
    const info = o && o.payload && o.payload.info;
    if (o.type !== 'event_msg' || o.payload.type !== 'token_count' || !isObj(info)) return;
    if (!isObj(info.total_token_usage) && !isObj(info.last_token_usage)) return;
    if (!usageOf(info.total_token_usage) && !usageOf(info.last_token_usage)) return;
    out.push({ t: toMs(o.timestamp), sig: sigPart(info.total_token_usage) + '|' + sigPart(info.last_token_usage), line: out.lineNo });
  }, (b) => {
    line++;
    out.lineNo = line;
    return b.indexOf(P_TOKEN) !== -1 && b.indexOf(P_INFO_NULL) === -1;
  });
  return out;
}
function parentSignatures(parentId, file, cutoff) {
  const root = rootOf(file);
  if (!root) return null;
  const cands = rolloutIndex(root).get(String(parentId).toLowerCase());
  if (!cands || !cands.length) return null;
  const seen = new Set();
  const sigs = [];
  for (const c of [...cands].sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1))) {
    const tail = (RE_TAIL.exec(c) || [])[1];
    if (seen.has(tail)) continue; // 同一个分段在 sessions 和 archived_sessions 各有一份
    seen.add(tail);
    let tl = timelines.get(c);
    if (!tl) {
      const b = readBuf(c);
      tl = b ? tokenTimeline(b) : [];
      timelines.set(c, tl);
    }
    for (const e of tl) if (e.t && e.t <= cutoff) sigs.push(e.sig);
  }
  return sigs;
}
// 返回抄来的那段一直到第几行（含），没有返回 0
export function copiedPrefixEnd(buf, file, nameId) {
  const nl = buf.indexOf(10);
  let first;
  try {
    first = JSON.parse(buf.subarray(0, nl === -1 ? buf.length : nl).toString('utf8'));
  } catch {
    return 0;
  }
  if (!first || first.type !== 'session_meta' || !isObj(first.payload)) return 0;
  const m = first.payload;
  const spawn = m.source && m.source.subagent && m.source.subagent.thread_spawn;
  const parent = m.forked_from_id || (spawn && spawn.parent_thread_id);
  if (!parent || parent === m.id) return 0;
  if (m.id && String(m.id) !== nameId) return 0; // 续写文件：不抄父会话
  if (m.forked_from_ordinal_exclusive > 0 && first.ordinal === m.forked_from_ordinal_exclusive) return 0; // 新版分叉不抄
  const cutoff = toMs(first.timestamp);
  if (!cutoff) return 0;
  const child = tokenTimeline(buf);
  if (!child.length) return 0;
  const sigs = parentSignatures(parent, file, cutoff);
  let n = 0;
  if (sigs) {
    let off = 0;
    for (const e of child) {
      const i = sigs.indexOf(e.sig, off);
      if (i === -1) break;
      off = i + 1;
      n++;
    }
  } else {
    // 父会话文件不在了（CC Switch 这时整个文件不记）：开头和分叉同一秒内冒出来的令牌记录当作抄来的
    while (n < child.length && child[n].t && child[n].t - cutoff < 1000) n++;
  }
  return n ? child[n - 1].line : 0;
}

function idOfName(file) {
  const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl(\.zst)?$/i.exec(file);
  return m ? m[1] : path.basename(file).replace(/\.jsonl(\.zst)?$/, '');
}

function roots(io) {
  const out = [];
  if (io.env.CODEX_HOME) out.push(io.env.CODEX_HOME);
  out.push(path.join(io.home, '.codex'));
  return [...new Set(out)];
}

export default {
  id: 'codex',
  name: 'Codex',
  full: 'OpenAI Codex',

  find(io) {
    const files = [];
    const seen = new Set();
    this._dbs = [];
    for (const root of roots(io)) {
      for (const sub of ['sessions', 'archived_sessions']) {
        const dir = path.join(root, sub);
        if (!exists(dir)) continue;
        for (const f of walk(dir, { keep: (full, name) => /^rollout-.*\.jsonl(\.zst)?$/.test(name), maxDepth: 5 })) {
          if (!f.size) continue;
          const id = idOfName(f.path);
          if (seen.has(id)) continue; // 同一个文件既有明文又有压缩版时只读一份
          seen.add(id);
          files.push(f);
        }
      }
      const db = path.join(root, 'state_5.sqlite');
      if (exists(db)) this._dbs.push(db);
    }
    return files;
  },

  parse(file, ctx) {
    let buf;
    if (file.path.endsWith('.zst')) buf = readZstd(file.path);
    else {
      try {
        buf = fs.readFileSync(file.path);
      } catch {
        buf = null;
      }
    }
    ctx.bytes(file.size || 0);
    if (!buf || !buf.length) return;

    const emit = ctx.emit;
    const nameId = idOfName(file.path);
    let meta = null;
    let sid = nameId;
    let sub = false;
    let cwd = '';
    let hs = -1; // 小于这个 ordinal 的行是从父会话抄来的
    let cont = false; // 续写文件
    let model = '';
    const lastOrd = lastOrdinal(buf);
    const copiedEnd = copiedPrefixEnd(buf, file.path, nameId); // 开头抄来的父会话记录到第几行
    let lineNo = 0;
    let hw = null; // 累计值的最高水位 {input, cached, cw, output}（抄来的那段也算进去，当子代理只有累计值时的起点）
    let prevSig = null; // 上一条 token_count 的指纹
    const sigBySrc = new Map(); // 每个 limit_id 最近一条的指纹
    let pending = null; // 还没配上 token_count 的 token_usage_record
    let pendChars = 0;
    let lastT = 0;
    const seenIds = new Set(); // 工具调用 id：执行条目和调用记录只算一次
    let open = []; // 尚未收尾的代码模式 exec

    const tool = (t, name, extra) => {
      emit({ k: 't', sid, t, sub, cwd, name, act: actOf(name), ...extra });
    };
    const flushExec = () => {
      if (!open.length) return;
      for (const x of open) {
        if (x.items) continue;
        for (const c of x.calls) {
          if (c.name === 'apply_patch') continue;
          const ev = {};
          if (c.cmd) ev.cmd = c.cmd;
          tool(x.t, c.name, ev);
        }
        if (x.calls.some((c) => c.name === 'apply_patch')) {
          const ps = parsePatch(x.js);
          if (ps.length) for (const p of ps) tool(x.t, 'apply_patch', { act: p.kind === 'Add' ? 'write' : 'edit', file: p.file, add: p.add, del: p.del, edit: 1 });
          else tool(x.t, 'apply_patch', {});
        }
      }
      open = [];
    };

    const want = (line) => {
      lineNo++;
      if (line.length < 40) return false;
      if (line.indexOf(P_META) !== -1 && line.indexOf(P_META) < 200) return !meta;
      // 抄来的父会话记录：只看令牌和模型（当起点），别的一律不解码
      let inPrefix = lineNo <= copiedEnd;
      if (hs > 0) {
        const m = ORD.exec(line.subarray(0, 120).toString('latin1'));
        if (m && +m[1] < hs) inPrefix = true;
      }
      if (line.indexOf(P_TOKEN) !== -1) return line.indexOf(P_INFO_NULL) === -1;
      if (line.indexOf(P_TURN) !== -1) return true;
      { const r = line.indexOf(P_REC); if (r !== -1 && r < 200) return true; }
      { const r = line.indexOf(P_SETTINGS); if (r !== -1 && r < 300) return true; }
      if (inPrefix) return false;
      if (line.indexOf(P_ITEM) !== -1) return line.indexOf(P_REASON_ITEM) === -1;
      if (line.indexOf(P_FCALL) !== -1 || line.indexOf(P_CCALL) !== -1 || line.indexOf(P_WEB) !== -1 || line.indexOf(P_IMG) !== -1 || line.indexOf(P_TSEARCH) !== -1) return true;
      // 工具输出、回复、思考：说明上一个 exec 外壳已经跑完了
      if (open.length && line.indexOf(P_RESP) !== -1) {
        const head = line.subarray(0, 200);
        if (head.indexOf(P_OUT) !== -1 || head.indexOf(B('"type":"message"')) !== -1 || head.indexOf(B('"type":"reasoning"')) !== -1) flushExec();
      }
      return false;
    };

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
        const p = o.payload;
        if (!p || typeof p !== 'object') return;
        const type = o.type;

        if (type === 'session_meta') {
          if (meta) return;
          meta = p;
          if (p.id) sid = String(p.id);
          cont = sid !== nameId && (o.ordinal || 0) > 0;
          sub = isProgram(p);
          cwd = typeof p.cwd === 'string' ? p.cwd.replace(/^\\\\\?\\/, '') : '';
          // 旧版把这个序号写在文件末尾之后：文件里没有达到它的行 → 整个文件都是子代理自己的
          if (typeof p.subagent_history_start_ordinal === 'number' && p.subagent_history_start_ordinal <= lastOrd) hs = p.subagent_history_start_ordinal;
          return;
        }
        if (!meta) return;
        const inPrefix = lineNo <= copiedEnd || (hs > 0 && typeof o.ordinal === 'number' && o.ordinal < hs);

        if (type === 'turn_context') {
          const m = cleanModel(typeof p.model === 'string' ? p.model : p.info && p.info.model);
          if (m) model = m;
          return;
        }
        if (type === 'event_msg' && p.type === 'thread_settings_applied') {
          // 恢复的会话、桌面版换模型时不一定再写 turn_context（CC Switch 同样处理）
          const m = cleanModel(p.thread_settings && p.thread_settings.model);
          if (m) model = m;
          return;
        }
        const t = toMs(o.timestamp);
        if (!t) return;
        const emitUse = (d, at, mdl) => {
          if (!d.input && !d.cached && !d.output) return; // CC Switch：这三样都为 0 不算一次调用
          lastT = at;
          emit({ k: 'a', sid, t: at, sub, cwd, model: mdl, in: d.input - d.cached - d.cw, out: d.output, cr: d.cached, cw: d.cw, chars: pendChars });
          pendChars = 0;
        };

        if (type === 'token_usage_record') {
          pending = null;
          const u = usageOf(p.usage);
          if (u && !zero4(u)) pending = { u, t, model, inPrefix };
          return;
        }

        if (type === 'event_msg' && p.type === 'token_count') {
          const info = p.info;
          if (!isObj(info) || (!isObj(info.total_token_usage) && !isObj(info.last_token_usage))) return;
          const im = cleanModel(info.model || info.model_name || p.model);
          if (im) model = im;
          const total = usageOf(info.total_token_usage);
          const last = usageOf(info.last_token_usage);
          if (pending) {
            // 远程压缩：本次用量只写在 token_usage_record 里，随后的 token_count 本次为 0 → 用记录补记
            const pd = pending;
            pending = null;
            if (last && zero4(last) && !same4(last, pd.u) && !pd.inPrefix) emitUse(clampUsage(pd.u), pd.t, pd.model);
          }
          if (!total && !last) return;
          const src = p.rate_limits && typeof p.rate_limits.limit_id === 'string' && p.rate_limits.limit_id ? p.rate_limits.limit_id : '';
          const sig = sigPart(info.total_token_usage) + '|' + sigPart(info.last_token_usage);
          const dup = !!total && (sigBySrc.get(src) === sig || prevSig === sig);
          if (total) sigBySrc.set(src, sig);
          prevSig = sig;
          let d = null;
          if (dup) d = null;
          else if (last) d = last;
          else if (hw) d = { input: Math.max(0, total.input - hw.input), cached: Math.max(0, total.cached - hw.cached), cw: Math.max(0, total.cw - hw.cw), output: Math.max(0, total.output - hw.output) };
          else if (!cont) d = total; // 新会话从 0 起算；续写文件看不到前一段，第一条只当起点
          if (total) {
            if (hw) for (const k of ['input', 'cached', 'cw', 'output']) hw[k] = Math.max(hw[k], total[k]);
            else hw = { ...total };
          }
          if (!d || inPrefix) return; // 抄来的父会话记录：只记水位，不记账
          emitUse(clampUsage(d), t, model);
          return;
        }
        if (inPrefix) return;

        if (type === 'event_msg' && p.type === 'item_completed') {
          const it = p.item;
          if (!it || typeof it !== 'object') return;
          switch (it.type) {
            case 'UserMessage': {
              if (sub) return;
              const text = humanText(it.content);
              if (text === null) return;
              emit({ k: 'u', sid, t, text, cwd });
              return;
            }
            case 'AgentMessage': {
              if (Array.isArray(it.content)) for (const b of it.content) if (b && typeof b.text === 'string') pendChars += b.text.length;
              return;
            }
          }
          if (it.id && seenIds.has(it.id)) return;
          let hit = true;
          switch (it.type) {
            case 'CommandExecution':
              tool(t, 'exec_command', { act: 'run', cmd: cmdOf(it.command) });
              break;
            case 'FileChange': {
              const ch = it.changes && typeof it.changes === 'object' ? it.changes : {};
              for (const [f, v] of Object.entries(ch)) {
                const d = diffCount(v);
                tool(t, 'apply_patch', { act: v && v.type === 'add' ? 'write' : 'edit', file: (v && v.move_path) || f, add: d.add, del: d.del, edit: 1 });
              }
              break;
            }
            case 'McpToolCall': {
              const name = 'mcp__' + (it.server || 'mcp') + '__' + (it.tool || '');
              tool(t, name.slice(0, 60), {});
              break;
            }
            case 'WebSearch':
              tool(t, 'web_search', { act: 'web' });
              break;
            case 'ImageView':
              tool(t, 'view_image', { act: 'read' });
              break;
            case 'Extension': {
              const kind = String(it.kind || '');
              if (/image/i.test(kind)) tool(t, 'image_gen', { act: 'image' });
              else if (/web|search/i.test(kind)) tool(t, kind.slice(0, 40), { act: 'web' });
              else tool(t, kind.slice(0, 40) || 'extension', {});
              break;
            }
            case 'DynamicToolCall':
              tool(t, String(it.tool || 'dynamic_tool').slice(0, 40), {});
              break;
            case 'Plan':
              tool(t, 'update_plan', { act: 'plan' });
              break;
            default:
              hit = false; // SubAgentActivity / CollabAgentToolCall 与 spawn_agent 等调用重复，不记
          }
          if (hit) {
            if (it.id) seenIds.add(it.id);
            for (const x of open) x.items++;
          }
          return;
        }

        if (type !== 'response_item') return;
        const pt = p.type;
        if (pt === 'function_call' || pt === 'custom_tool_call') {
          const name = String(p.name || '');
          if (!name) return;
          const id = p.call_id || p.id;
          if (name === 'exec' && pt === 'custom_tool_call') {
            // 代码模式外壳：等里面的执行条目；没有就按代码里的调用补记
            open.push({ t, js: typeof p.input === 'string' ? p.input : '', calls: innerCalls(p.input), items: 0 });
            if (id) seenIds.add(id);
            return;
          }
          if (id && seenIds.has(id)) return;
          if (id) seenIds.add(id);
          if (name === 'apply_patch') {
            const args = pt === 'custom_tool_call' ? p.input : parseArgs(p.arguments).input;
            const ps = parsePatch(args);
            if (ps.length) for (const x of ps) tool(t, 'apply_patch', { act: x.kind === 'Add' ? 'write' : 'edit', file: x.file, add: x.add, del: x.del, edit: 1 });
            else tool(t, 'apply_patch', {});
            return;
          }
          const ev = {};
          if (name === 'shell_command' || name === 'shell' || name === 'exec_command' || name === 'local_shell') {
            const a = parseArgs(p.arguments);
            ev.cmd = cmdOf(a.command !== undefined ? a.command : a.cmd);
          }
          tool(t, name.slice(0, 60), ev);
          return;
        }
        if (pt === 'web_search_call') {
          if (p.id && seenIds.has(p.id)) return;
          if (p.id) seenIds.add(p.id);
          tool(t, 'web_search', { act: 'web' });
          return;
        }
        if (pt === 'image_generation_call') {
          tool(t, 'image_generation', { act: 'image' });
          return;
        }
        if (pt === 'tool_search_call') {
          tool(t, 'tool_search', { act: 'search' });
        }
      },
      want
    );
    flushExec();
    if (pendChars && lastT) emit({ k: 'a', more: true, sid, t: lastT, sub, cwd, model, out: 0, chars: pendChars });
  },

  // 会话标题：state_5.sqlite 的 threads.title（只补给已经统计到的人聊会话）
  after(shard, ctx) {
    const dbs = this._dbs || [];
    if (!dbs.length) return;
    const sessions = shard.sessions || {};
    for (const db of dbs) {
      withDB(db, (d) => {
        if (!d.has('threads')) return;
        d.each('select id, title from threads', [], (r) => {
          const se = sessions[r.id];
          if (!se || se.title || !r.title) return;
          ctx.emit({ k: 's', sid: r.id, t: se.t0, title: String(r.title).slice(0, 200) });
        });
      });
    }
  },
};
