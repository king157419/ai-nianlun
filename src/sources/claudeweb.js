// Claude 网页版 / 桌面版聊天（读 claude.ai 官方「导出数据」压缩包里的 conversations.json）
//
// 获取：claude.ai 设置 → 隐私 → 导出数据，邮件发来 zip。用户用 --path（io.extra）交进来 zip、目录或文件；
// 也看 ~/Downloads 下名字像导出包的 zip（data-….zip，或名字带 claude）。
// 和 ChatGPT 的文件同名（conversations.json），靠内容认领：有 chat_messages 的是这家，有 mapping 的是 ChatGPT（见 chatgpt.js 的 sniffExport）。
// 绝不读 users.json（姓名、邮箱、手机号）；只解开 conversations*.json 这一个条目。
// 格式依据（Anthropic 没有字段文档，可信度中）：内部调研和调查笔记，
//   第三方解析器 pond-db（claude_ai_export.rs）、llm-conversations-viewer：
//   - 整个文件是 JSON 数组；会话：uuid、name、summary、created_at、updated_at（ISO 字符串）、chat_messages
//   - 消息：uuid、sender（human / assistant）、created_at、text（老格式纯文本）、content（块数组：text、thinking、
//     tool_use{name,input}、tool_result）、attachments、files
//   - 没有令牌数；多数导出也没有模型名（有就用：会话或消息上的 model 字段，未验证）
// 计数口径：
//   - chat_messages 为空的会话跳过；同一条消息按 uuid 去重（多份导出重叠时也只算一次）。
//   - 分支（编辑重发）：导出里是拍平还是带重复，资料没说清（未验证）。若消息带 parent_message_uuid，
//     就只走「最后一条消息往上」的那条分支；否则全部按 uuid 去重后照算。
//   - 一轮 = 一句人话 + 后面所有助手消息；第一条助手消息算一次回复，其余只补字数。
//     字数只算 text 块（没有 content 时退回 text 字段），不算思考和工具参数。
//   - 助手的 tool_use 块记一次动手（工具名到类别的对应是猜的）。

import { cleanModel, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { eachConversation, findExports } from './chatgpt.js';

function actOf(name) {
  const n = String(name || '').toLowerCase();
  if (/web_search|web_fetch|search_web|fetch/.test(n)) return 'web';
  if (/^(repl|analysis|code_execution|bash|run)/.test(n)) return 'run';
  if (/create_file|^artifacts?$|^write/.test(n)) return 'write';
  if (/str_replace|edit|update/.test(n)) return 'edit';
  if (/^view$|read|drive_search|google_drive/.test(n)) return 'read';
  if (/image/.test(n)) return 'image';
  if (/search/.test(n)) return 'search';
  if (/^(computer|browser)/.test(n)) return 'browser';
  if (n.includes(':') || n.includes('__') || n.startsWith('mcp')) return 'mcp';
  return 'other';
}

function textOf(m) {
  let text = '';
  let has = false;
  if (Array.isArray(m.content)) {
    for (const b of m.content) {
      if (b && b.type === 'text' && typeof b.text === 'string') {
        has = true;
        if (b.text) text += (text ? '\n' : '') + b.text;
      }
    }
  }
  if (!has && typeof m.text === 'string') text = m.text;
  return text;
}

// 若消息带父指针，取最后一条消息所在的分支；否则原样
function branch(msgs) {
  const withParent = msgs.some((m) => m && typeof m.parent_message_uuid === 'string');
  if (!withParent) return msgs;
  const byId = new Map();
  for (const m of msgs) if (m && typeof m.uuid === 'string') byId.set(m.uuid, m);
  let leaf = null;
  let lt = -Infinity;
  msgs.forEach((m, i) => {
    if (!m) return;
    const t = toMs(m.created_at) || i;
    if (t >= lt) {
      lt = t;
      leaf = m;
    }
  });
  const out = [];
  const seen = new Set();
  for (let m = leaf; m && !seen.has(m.uuid); m = byId.get(m.parent_message_uuid)) {
    seen.add(m.uuid);
    out.push(m);
  }
  return out.reverse();
}

function handleConv(c, ctx) {
  const st = ctx.state;
  const sid = String(c.uuid || c.id || '');
  if (!sid || !Array.isArray(c.chat_messages)) {
    ctx.bad();
    return;
  }
  if (!c.chat_messages.length) return;
  const convModel = cleanModel(c.model);
  let lastT = toMs(c.created_at) || 0;
  let inTurn = false;
  let any = false;
  for (const m of branch(c.chat_messages)) {
    if (!m || typeof m !== 'object') {
      ctx.bad();
      continue;
    }
    const role = m.sender;
    if (role !== 'human' && role !== 'assistant') continue;
    let t = toMs(m.created_at);
    if (!(t > 0) && Array.isArray(m.content) && m.content[0]) t = toMs(m.content[0].start_timestamp);
    if (!(t > 0)) t = lastT || toMs(c.updated_at) || 0;
    if (!t) {
      ctx.bad();
      continue;
    }
    lastT = t;
    if (m.uuid) {
      const h = h53(sid + ':' + m.uuid);
      if (st.seen.has(h)) {
        inTurn = role === 'assistant';
        continue;
      }
      st.seen.add(h);
    }
    if (role === 'human') {
      inTurn = false;
      const text = textOf(m).trim();
      const att = (Array.isArray(m.attachments) && m.attachments.length) || (Array.isArray(m.files) && m.files.length);
      if (!text && !att) continue;
      any = true;
      ctx.emit({ k: 'u', sid, t, text });
      continue;
    }
    if (Array.isArray(m.content)) {
      for (const b of m.content) {
        if (b && b.type === 'tool_use' && b.name) ctx.emit({ k: 't', sid, t, name: String(b.name).slice(0, 60), act: actOf(b.name) });
      }
    }
    // 字数：各 text 块长度相加（拼接用的换行不算）
    let chars = 0;
    if (Array.isArray(m.content) && m.content.some((b) => b && b.type === 'text')) {
      for (const b of m.content) if (b && b.type === 'text' && typeof b.text === 'string') chars += b.text.length;
    } else if (typeof m.text === 'string') chars = m.text.length;
    const model = cleanModel(m.model) || convModel;
    if (!inTurn) {
      inTurn = true;
      any = true;
      ctx.emit({ k: 'a', sid, t, model, chars });
    } else if (chars) {
      ctx.emit({ k: 'a', more: true, sid, t, model, chars });
    }
  }
  if (any && typeof c.name === 'string' && c.name.trim()) ctx.emit({ k: 's', sid, t: lastT, title: c.name.trim() });
}

const DL_NAME = /^(data-.*|.*claude.*)\.zip$/i;

export default {
  id: 'claudeweb',
  name: 'Claude 网页版',
  full: 'Claude 网页版（导出数据）',

  find(io) {
    return findExports(io, 'claudeweb', DL_NAME);
  },

  parse(file, ctx) {
    if (!ctx.state.seen) ctx.state.seen = new Set();
    return eachConversation(file, ctx, (c) => handleConv(c, ctx));
  },
};
