// Pi（开源命令行编程智能体，badlogic/pi-mono → earendil-works/pi，npm 包 @mariozechner/pi-coding-agent、@earendil-works/pi-coding-agent）
// 本机装过但没有会话，下面照官方文档和源码写，**没在真实记录上验证**，测试用的是照文档造的样例。
// 依据（2026-12-08 核对，earendil-works/pi 的 main 分支）：
//   - packages/coding-agent/docs/session-format.md、sessions.md、message-types.md
//   - packages/coding-agent/src/config.ts：代理目录默认 ~/.pi/agent，环境变量 PI_CODING_AGENT_DIR 可改（会展开 ~）；
//     会话目录 = <代理目录>/sessions；PI_CODING_AGENT_SESSION_DIR（或 --session-dir、settings.json 的 sessionDir）直接指定会话目录
//   - packages/coding-agent/src/core/session-manager.ts：默认目录 sessions/--<cwd 去掉开头分隔符，/ \ : 换成 ->--/<时间>_<会话id>.jsonl；
//     指定了会话目录时文件直接放在那个目录里（不再按 cwd 分子目录）
//   - packages/coding-agent/src/core/tools/*.ts：内置工具 read、bash、powershell、edit、write、grep、find、ls
//   - packages/ai/src/api/openai-completions.ts：usage.input 已经扣掉缓存读写（和本项目「in 不含缓存」同一口径）
// 三个系统都是家目录下的 ~/.pi/agent/sessions（Windows 也一样），苹果、Linux、Windows 均未在真实记录上验证。
// settings.json 里的 sessionDir 不读：设置和登录文件（auth.json、settings.json、models.json）一律不碰，只认环境变量。
// Claudian（Obsidian 插件）用 RPC 方式跑 Pi，Pi 照样写这些文件，不用特别处理。
//
// 格式：每行一个 JSON。第一行是会话头 {type:'session', version:3, id, timestamp(ISO), cwd, parentSession?}；
//   其余每行 {type, id(8 位十六进制), parentId, timestamp(ISO)}，type 有 message、model_change、thinking_level_change、
//   usage、compaction、branch_summary、context_edit、custom、custom_message、label、session_info。
//   message.message.role：system / user / assistant / toolResult，以及 bashExecution、custom、branchSummary、compactionSummary；
//   message.message.timestamp 是毫秒。
// 坑：
//   1. 分支（/tree）都在同一个文件里，靠 parentId 连成树；每一行只算一次，所有分支都算（那些请求都真的发过）。
//   2. /fork、/clone、forkFrom 会新开一个文件，把原会话的行原样抄过去（id、timestamp 都不变）。
//      所以所有文件放在同一组里，按「行 id + 时间」跨文件去重；文件名开头的时间当创建时间排序，原会话先读。
//   3. 只有 role=user 的才是人说的话；system（提示词和工具清单）、custom_message / custom（扩展注入）、
//      compaction、branch_summary（摘要）、bashExecution（人自己用 ! 跑的命令）都不算。
//      用 /skill:名字 调技能时，用户消息开头会被换成 <skill …>…</skill> 整段技能正文，只留后面人打的字。
//   4. assistant 每条是一次模型调用，带自己的 usage {input, output, cacheRead, cacheWrite, cacheWrite1h?, reasoning?, cost}；
//      reasoning 已经含在 output 里，不再加。stopReason 为 error / aborted 且没有令牌、没有内容的不算回复。
//   5. 不算回复但花了令牌的：usage 行（缓存预热等）、compaction / branch_summary 里的 usage（生成摘要）、
//      toolResult 里的 usage（工具内部又调了模型）→ 令牌照算，用 more:true 不算一次回复。
//   6. usage.cost 是 Pi 自己按价目算的钱。本项目各家统一按自己的价目表折算，这里也只交令牌，不用它记的钱。
//   7. 第 1、2 版的老文件没有 id（打开时 Pi 才会迁移改写），这种按「会话 + 第几行」去重。

import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, walk } from '../node/io.js';
import { eachLine } from '../node/lines.js';

const SKILL = /^<skill name="[^"]*" location="[^"]*">\n[\s\S]*?\n<\/skill>(?:\n\n)?/;

function expandHome(p, home) {
  if (!p || typeof p !== 'string') return '';
  const s = p.trim();
  if (!s) return '';
  if (s === '~') return home;
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(home, s.slice(2));
  return s;
}

// 会话目录候选：{ dir, depth }。默认目录下按 cwd 分了一层子目录；直接指定的会话目录是平的
export function sessionDirs(io) {
  const env = io.env || {};
  const out = [];
  const custom = expandHome(env.PI_CODING_AGENT_SESSION_DIR, io.home);
  if (custom) out.push({ dir: custom, depth: 1 });
  const agent = expandHome(env.PI_CODING_AGENT_DIR, io.home);
  if (agent) out.push({ dir: path.join(agent, 'sessions'), depth: 1 });
  out.push({ dir: path.join(io.home, '.pi', 'agent', 'sessions'), depth: 1 });
  const seen = new Set();
  return out.filter((d) => {
    const k = path.resolve(d.dir).toLowerCase();
    if (seen.has(k) || !exists(d.dir)) return false;
    seen.add(k);
    return true;
  });
}

// 文件名开头的时间：2026-03-01T08-00-00-000Z_<id>.jsonl（冒号和点换成了 -）
function nameTime(name) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_/.exec(name);
  if (!m) return 0;
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
  return Number.isNaN(t) ? 0 : t;
}

function actOf(name) {
  const n = String(name || '').toLowerCase();
  switch (n) {
    case 'read':
      return 'read';
    case 'edit':
    case 'multiedit':
    case 'apply_patch':
    case 'patch':
      return 'edit';
    case 'write':
      return 'write';
    case 'bash':
    case 'powershell':
    case 'shell':
      return 'run';
    case 'grep':
    case 'find':
    case 'ls':
    case 'glob':
      return 'search';
    case 'web_search':
    case 'web_fetch':
    case 'websearch':
    case 'webfetch':
    case 'fetch':
      return 'web';
    case 'task':
    case 'subagent':
      return 'agent';
    case 'todo':
    case 'todowrite':
      return 'plan';
  }
  if (/browser|playwright|chrome/.test(n)) return 'browser';
  if (n.startsWith('mcp') || n.includes('__')) return 'mcp';
  if (n.startsWith('skill')) return 'skill';
  return 'other';
}

function userText(content) {
  let text = '';
  let other = false;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    for (const b of content) {
      if (!b) continue;
      if (b.type === 'text' && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
      else other = true;
    }
  }
  return { text: text.replace(SKILL, '').trim(), skill: SKILL.test(text), other };
}

function toolEvent(b, base) {
  const name = String(b.name || '');
  const a = b.arguments && typeof b.arguments === 'object' ? b.arguments : {};
  const ev = { ...base, k: 't', name: name.slice(0, 60), act: actOf(name) };
  const file = a.path || a.file_path || a.filePath;
  if (ev.act === 'run' && typeof a.command === 'string') ev.cmd = a.command.slice(0, 80);
  if (ev.act === 'edit' && typeof file === 'string') {
    ev.file = file;
    ev.edit = 1;
    ev.add = 0;
    ev.del = 0;
    // 现在的写法：edits: [{oldText, newText}]；老写法：顶层 oldText / newText
    const list = Array.isArray(a.edits) ? a.edits : [a];
    for (const e of list) {
      if (!e || typeof e !== 'object') continue;
      ev.add += countLines(e.newText != null ? e.newText : e.new_string);
      ev.del += countLines(e.oldText != null ? e.oldText : e.old_string);
    }
  } else if (ev.act === 'write' && typeof file === 'string') {
    ev.file = file;
    ev.edit = 1;
    ev.add = countLines(a.content);
  }
  return ev;
}

const num = (v) => (typeof v === 'number' && v > 0 ? v : 0);

function tokens(u) {
  if (!u || typeof u !== 'object') return null;
  const k = { in: num(u.input), out: num(u.output), cr: num(u.cacheRead), cw: num(u.cacheWrite) };
  const w1 = num(u.cacheWrite1h);
  if (w1) k.cw1h = Math.min(w1, k.cw);
  return k;
}

export default {
  id: 'pi',
  name: 'Pi',
  full: 'Pi 编程智能体',

  find(io) {
    const files = [];
    const seen = new Set();
    for (const { dir, depth } of sessionDirs(io)) {
      for (const f of walk(dir, { keep: (full, name) => name.endsWith('.jsonl'), maxDepth: depth })) {
        const k = path.resolve(f.path).toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        // 分叉出来的文件会抄原会话的行，全放一组跨文件去重；按文件名里的创建时间排，原会话先读
        f.group = 'pi';
        const nt = nameTime(path.basename(f.path));
        if (nt) f.btime = nt;
        files.push(f);
      }
    }
    return files;
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.seen) st.seen = new Set();
    const emit = ctx.emit;
    const m0 = /_([^_]+)\.jsonl$/.exec(path.basename(file.path));
    let sid = m0 ? m0[1] : path.basename(file.path, '.jsonl');
    let cwd = '';
    let model = '';
    let title = '';
    let lastT = 0;
    let any = false;
    let line = 0;

    const fresh = (o) => {
      const key = o.id ? 'e\u0000' + o.id + '\u0000' + (o.timestamp || '') : 'l\u0000' + sid + '\u0000' + line;
      const h = h53(key);
      if (st.seen.has(h)) return false;
      st.seen.add(h);
      return true;
    };

    const ok = eachLine(
      file.path,
      (buf) => {
        line++;
        let o;
        try {
          o = JSON.parse(buf);
        } catch {
          ctx.bad();
          return;
        }
        if (!o || typeof o !== 'object') {
          ctx.bad();
          return;
        }
        const type = o.type;
        if (type === 'session') {
          if (typeof o.id === 'string' && o.id) sid = o.id;
          if (typeof o.cwd === 'string') cwd = o.cwd;
          return;
        }
        if (type === 'model_change') {
          if (o.modelId) model = cleanModel(String(o.modelId));
          return;
        }
        if (type === 'session_info') {
          if (typeof o.name === 'string') title = o.name.trim();
          return;
        }
        const usageOnly = type === 'usage' || type === 'compaction' || type === 'branch_summary';
        if (type !== 'message' && !usageOnly) return; // custom、custom_message、label、context_edit 等不是对话

        let t = toMs(o.timestamp);
        const m = type === 'message' ? o.message : null;
        if (type === 'message' && (!m || typeof m !== 'object')) {
          ctx.bad();
          return;
        }
        if (!(t > 1e12) && m) t = toMs(m.timestamp);
        if (!(t > 1e12)) {
          ctx.bad();
          return;
        }
        if (!fresh(o)) return;
        const base = { sid, t, cwd };

        if (usageOnly) {
          const k = tokens(o.usage);
          if (!k || !(k.in || k.out || k.cr || k.cw)) return;
          emit({ ...base, k: 'a', more: true, model: cleanModel(o.model) || model, ...k, chars: 0 });
          return;
        }

        const role = m.role;
        if (role === 'user') {
          const u = userText(m.content);
          if (!u.text && !u.other && !u.skill) return;
          any = true;
          lastT = Math.max(lastT, t);
          emit({ ...base, k: 'u', text: u.text });
          return;
        }
        if (role === 'toolResult') {
          const k = tokens(m.usage);
          if (k && (k.in || k.out || k.cr || k.cw)) emit({ ...base, k: 'a', more: true, model, ...k, chars: 0 });
          return;
        }
        if (role !== 'assistant') return; // system、bashExecution、custom、各种摘要
        const content = Array.isArray(m.content) ? m.content : [];
        let chars = 0;
        let calls = 0;
        for (const b of content) {
          if (!b) continue;
          if (b.type === 'text' && typeof b.text === 'string') chars += b.text.length;
          else if (b.type === 'toolCall' && b.name) {
            calls++;
            emit(toolEvent(b, base));
          }
        }
        const k = tokens(m.usage) || { in: 0, out: 0, cr: 0, cw: 0 };
        const used = k.in || k.out || k.cr || k.cw;
        if (!used && !chars && !calls) return; // 报错、被打断、空的占位
        if (m.model) model = cleanModel(String(m.model)) || model;
        any = true;
        lastT = Math.max(lastT, t);
        emit({ ...base, k: 'a', model: cleanModel(m.model) || model, ...k, chars });
      },
      null,
      ctx.bytes
    );
    if (!ok) return;
    if (any && title) emit({ k: 's', sid, t: lastT, title, cwd });
  },
};
