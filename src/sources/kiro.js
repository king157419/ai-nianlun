// Kiro（亚马逊的 VS Code 系智能体编辑器）
// 记录位置：<应用数据>/Kiro/User/globalStorage/kiro.kiroagent/default/<工作区哈希>/<执行哈希>
//   每个没有扩展名的 JSON 文件是一次「代理执行」（用户发一句话，代理跑一轮）。
//   Windows（%APPDATA%）已验证；苹果（~/Library/Application Support）、Linux（~/.config）照 VS Code 惯例写，未验证。
//   同目录下还有一个工作区级的索引文件（顶层是 {executions:[…]}），不是执行，跳过。
// 字段：executionId、chatSessionId、status（succeed / aborted / failed）、startTime、endTime（毫秒）、
//   input.data.messages（到这一轮为止的整段对话，最后一条 user 就是这一轮人说的话）、
//   actions[]（intentClassification、model、say、runCommand…，带 actionState、emittedAt）。
// 坑（详见内部调查笔记）：
//   1. 每次执行都把之前的对话整段带上 → 只取最后一条 user 消息，按「会话 + 它在对话里的位置」去重。
//      失败、中止的执行也是人发过的话，照算；它们会留在后续执行的对话历史里占一个位置。
//   2. 没有可靠的令牌和模型名：dev_data/tokens_generated.jsonl 没有时间、模型只写 agent，不用；
//      usageSummary 只有平台积分（credit），也不是令牌。回复的令牌一律记 0，模型留空。
//   3. 回复按 actionType === 'model' 且 actionState === 'Success' 的动作计，一次执行里可以有好几步；
//      正文字数取 say 动作的 output.message。
//   4. 记录里没有工作目录（只有工作区哈希），cwd 留空。

import path from 'node:path';
import { h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, readJSON, walk } from '../node/io.js';

const NOT_TOOL = new Set(['intentClassification', 'model', 'say', 'displayError', 'userInput', 'askUser']);

function actOf(type) {
  const s = String(type);
  if (/command|pwsh|shell|bash/i.test(s)) return 'run';
  if (/^(create|write)/i.test(s)) return 'write';
  if (/replace|edit|append|delete/i.test(s)) return 'edit';
  if (/read|open/i.test(s)) return 'read';
  if (/search|grep|find|list/i.test(s)) return 'search';
  if (/fetch|web|url/i.test(s)) return 'web';
  if (/mcp/i.test(s)) return 'mcp';
  return 'other';
}

function textOf(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  let s = '';
  for (const b of content) if (b && b.type === 'text' && typeof b.text === 'string') s += (s ? '\n' : '') + b.text;
  return s.trim();
}

export default {
  id: 'kiro',
  name: 'Kiro',
  full: 'Kiro',

  find(io) {
    const dir = path.join(io.appData, 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent', 'default');
    if (!exists(dir)) return [];
    const files = walk(dir, { keep: (full, name) => !name.includes('.'), maxDepth: 1 });
    for (const f of files) {
      const rel = path.relative(dir, f.path).split(path.sep);
      f.group = rel.length > 1 ? rel[0] : 'root';
    }
    return files;
  },

  parse(file, ctx) {
    ctx.bytes(file.size);
    const o = readJSON(file.path);
    if (!o || typeof o !== 'object') {
      ctx.bad();
      return;
    }
    if (!o.executionId || Array.isArray(o.executions)) return; // 索引文件或别的东西
    const st = ctx.state;
    if (!st.seen) st.seen = new Set();
    const data = (o.input && o.input.data) || {};
    const sid = String(o.chatSessionId || data.chatSessionId || o.executionId);
    const t0 = toMs(o.startTime);
    if (!t0) return;
    const emit = ctx.emit;
    const cwd = '';

    // 这一轮人说的话：对话里最后一条 user
    const msgs = Array.isArray(data.messages) ? data.messages : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (!m || m.role !== 'user') continue;
      const text = textOf(m.content);
      const key = h53(sid + '\u0000' + i + '\u0000' + text);
      if (!st.seen.has(key)) {
        st.seen.add(key);
        emit({ k: 'u', sid, t: t0, text, cwd });
      }
      break;
    }

    const actions = Array.isArray(o.actions) ? o.actions : [];
    let pendingChars = 0;
    let lastA = null;
    for (const a of actions) {
      if (!a || !a.actionType) continue;
      const t = toMs(a.emittedAt) || toMs(a.endTime) || t0;
      if (a.actionType === 'model') {
        if (a.actionState !== 'Success') continue;
        lastA = { k: 'a', sid, t: toMs(a.endTime) || t, cwd, model: '', in: 0, out: 0, cr: 0, cw: 0, chars: 0 };
        emit(lastA);
        continue;
      }
      if (a.actionType === 'say') {
        const msg = a.output && typeof a.output.message === 'string' ? a.output.message : '';
        if (msg) {
          if (lastA) emit({ k: 'a', more: true, sid, t, cwd, model: '', out: 0, chars: msg.length });
          else pendingChars += msg.length;
        }
        continue;
      }
      if (NOT_TOOL.has(a.actionType)) continue;
      const ev = { k: 't', sid, t, cwd, name: a.actionType, act: actOf(a.actionType) };
      const inp = a.input || {};
      if (ev.act === 'run' && typeof inp.command === 'string') ev.cmd = inp.command.slice(0, 80);
      emit(ev);
    }
    if (pendingChars && !lastA && o.status === 'succeed') {
      emit({ k: 'a', sid, t: toMs(o.endTime) || t0, cwd, model: '', in: 0, out: 0, cr: 0, cw: 0, chars: pendingChars });
    }
  },
};
