// ChatGPT 网页版（读官方「导出数据」压缩包里的 conversations.json）
//
// 没有本地记录，只能读用户自己导出的包：设置 → 数据控制 → 导出数据，邮件发来 zip。
// 用户把 zip、解压后的目录或 conversations.json 用 --path（io.extra）交进来；也顺便看 ~/Downloads 下名字像导出包的 zip。
// 格式依据（OpenAI 没发布规范，可信度中）：内部调研笔记，社区解析资料
//   https://tomzxcode.github.io/llm-conversations-viewer/docs/formats 、mnem-ingest 的 Rust 解析器、OpenAI 社区帖：
//   - 整个文件是 JSON 数组，元素 = 一次会话：id（或 conversation_id）、title、create_time、update_time、mapping、current_node
//   - 大账号拆成 conversations-000.json、conversations-001.json …（都读）
//   - mapping 是树：{ 节点id: { id, message, parent, children } }；编辑重发、重新生成都会分叉
//   - message：id、author.role（system/user/assistant/tool）、create_time（秒，浮点，可能为 null）、
//     content.content_type（text、multimodal_text、code、thoughts…）、content.parts、metadata.model_slug、recipient
// 计数口径（宁可少算）：
//   - 只走「当前分支」：从 current_node 沿 parent 走到根。被编辑掉、重新生成掉的分支不算。
//     没有 current_node 时取最晚的叶子。同一条消息（按会话 id + 消息 id）在多份导出里重复出现只算一次。
//   - system、tool 角色不算；用户角色里隐藏的（自定义指令 user_editable_context、
//     metadata.is_visually_hidden_from_conversation、is_user_system_message）也不算。
//   - 一轮 = 一句人话 + 后面所有助手消息；助手调工具（recipient 不是 all）记一次动手，
//     第一条助手消息算一次回复，其余只补字数（more:true）。思考（thoughts、reasoning_recap）不计字数。
//   - 没有令牌数，不报。模型取 metadata.model_slug，没有再取 default_model_slug。
// 猜的部分：工具名（recipient）到动手类别的对应；隐藏消息的几个标记字段名。
// 大文件：conversations.json 可能几百 MB，按字节流切出数组里的每个会话再逐个 JSON.parse，不整个读进内存。

import fs from 'node:fs';
import path from 'node:path';
import { cleanModel, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { extraFiles, walk } from '../node/io.js';
import { readHead } from '../node/lines.js';
import { isZip, listZip, readEntryHead, streamEntry } from '../node/zip.js';

// ---------- 两家导出共用的小工具（claudeweb.js 也用） ----------

// 流式切 JSON 数组：push 进字节块，每凑齐数组里的一个对象/数组元素就交给 onItem(解析好的值)。
// 顶层是对象（不是数组）时，整个对象当作一个元素交出。坏元素调 onBad()。
export function jsonArraySplitter(onItem, onBad = () => {}) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  let top = 0; // 1 数组，2 对象
  let parts = null; // 正在收集的元素（跨块）
  const finish = (buf) => {
    parts.push(buf);
    const all = parts.length === 1 ? parts[0] : Buffer.concat(parts);
    parts = null;
    let v;
    try {
      v = JSON.parse(all.toString('utf8'));
    } catch {
      onBad();
      return;
    }
    onItem(v);
  };
  return {
    push(buf) {
      let s = parts ? 0 : -1;
      const n = buf.length;
      for (let i = 0; i < n; i++) {
        const c = buf[i];
        if (inStr) {
          if (esc) esc = false;
          else if (c === 92) esc = true;
          else if (c === 34) inStr = false;
          continue;
        }
        if (c === 34) {
          inStr = true;
          continue;
        }
        if (c === 123 || c === 91) {
          depth++;
          if (depth === 1) {
            top = c === 91 ? 1 : 2;
            if (top === 2) {
              parts = [];
              s = i;
            }
          } else if (depth === 2 && top === 1) {
            parts = [];
            s = i;
          }
        } else if (c === 125 || c === 93) {
          if (parts && ((depth === 2 && top === 1) || (depth === 1 && top === 2))) {
            finish(buf.subarray(s, i + 1));
            s = -1;
          }
          if (depth > 0) depth--;
        }
      }
      if (parts && s >= 0) parts.push(Buffer.from(buf.subarray(s)));
    },
    end() {
      if (parts) onBad();
      parts = null;
    },
  };
}

export function streamFile(file, onChunk) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (ok) => {
      if (!done) {
        done = true;
        resolve(ok);
      }
    };
    let rs;
    try {
      rs = fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
    } catch {
      return fin(false);
    }
    rs.on('data', (c) => {
      try {
        onChunk(c);
      } catch {
        rs.destroy();
        fin(false);
      }
    });
    rs.on('end', () => fin(true));
    rs.on('error', () => fin(false));
  });
}

// 看开头一段内容，判断是哪家的导出：'chatgpt' / 'claudeweb' / ''
export function sniffExport(head) {
  if (!head) return '';
  const s = head.replace(/^﻿/, '').trimStart();
  if (s[0] !== '[' && s[0] !== '{') return '';
  const a = head.search(/"mapping"\s*:\s*\{/);
  const b = head.search(/"chat_messages"\s*:\s*\[/);
  if (a >= 0 && (b < 0 || a < b)) return 'chatgpt';
  if (b >= 0) return 'claudeweb';
  if (/"author"\s*:\s*\{\s*"role"/.test(head)) return 'chatgpt';
  if (/"sender"\s*:\s*"(human|assistant)"/.test(head)) return 'claudeweb';
  return '';
}

const CONV_ENTRY = /(^|\/)conversations(-\d+)?\.json$/i;

// 找某一家的导出文件：用户指定的 + 下载目录里名字像的；按内容认领
export function findExports(io, kind, downloadName) {
  const out = [];
  const seen = new Set();
  const cands = extraFiles(io, (full, name) => /\.(json|zip)$/i.test(name));
  const dl = path.join(io.home || '', 'Downloads');
  for (const f of walk(dl, { keep: (full, name) => /\.zip$/i.test(name) && downloadName.test(name), maxDepth: 0 })) cands.push(f);
  for (const f of cands) {
    const key = path.resolve(f.path).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (/\.zip$/i.test(f.path) || isZip(f.path)) {
      const list = listZip(f.path);
      if (!list) continue;
      const ents = list.filter((e) => CONV_ENTRY.test(e.name) && !/(^|\/)__MACOSX\//.test(e.name)).sort((x, y) => (x.name < y.name ? -1 : 1));
      if (!ents.length) continue;
      if (sniffExport(readEntryHead(f.path, ents[0])) !== kind) continue;
      out.push({ ...f, group: kind + '-export', entries: ents });
    } else {
      const name = path.basename(f.path);
      // 用户明确指定的文件不要求叫 conversations.json，但要内容对得上
      if (!/\.json$/i.test(name)) continue;
      if (sniffExport(readHead(f.path, 256 * 1024)) !== kind) continue;
      out.push({ ...f, group: kind + '-export' });
    }
  }
  return out;
}

// 把导出文件里的每个会话交给 onConv。zip 里的每个 conversations*.json 都读。
export async function eachConversation(file, ctx, onConv) {
  const onItem = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c === 'object') onConv(c);
    } else if (Array.isArray(v.conversations)) {
      for (const c of v.conversations) if (c && typeof c === 'object') onConv(c);
    } else onConv(v);
  };
  const bad = () => ctx.bad();
  if (file.entries) {
    for (const e of file.entries) {
      const sp = jsonArraySplitter(onItem, bad);
      const ok = await streamEntry(file.path, e, (b) => sp.push(b));
      sp.end();
      if (!ok) ctx.bad();
    }
  } else {
    const sp = jsonArraySplitter(onItem, bad);
    const ok = await streamFile(file.path, (b) => sp.push(b));
    sp.end();
    if (!ok) ctx.bad();
  }
  ctx.bytes(file.size || 0);
}

// ---------- ChatGPT 自己的 ----------

function mainPath(mapping, current) {
  let id = typeof current === 'string' && mapping[current] ? current : null;
  if (!id) {
    let bt = -Infinity;
    for (const [k, n] of Object.entries(mapping)) {
      if (!n || typeof n !== 'object') continue;
      if (Array.isArray(n.children) && n.children.length) continue;
      const t = (n.message && +n.message.create_time) || 0;
      if (t >= bt) {
        bt = t;
        id = k;
      }
    }
  }
  const out = [];
  const seen = new Set();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    out.push(mapping[id]);
    id = mapping[id].parent;
  }
  return out.reverse();
}

function partsText(content) {
  if (!content || typeof content !== 'object') return { text: '', other: false };
  let text = '';
  let other = false;
  if (Array.isArray(content.parts)) {
    for (const p of content.parts) {
      if (typeof p === 'string') {
        if (p) text += (text ? '\n' : '') + p;
      } else if (p && typeof p === 'object') {
        if (typeof p.text === 'string' && p.content_type === 'text') text += (text ? '\n' : '') + p.text;
        else other = true;
      }
    }
  } else if (typeof content.text === 'string') text = content.text;
  return { text, other };
}

function actOf(r) {
  const n = String(r || '').toLowerCase();
  if (n === 'python' || n.startsWith('python')) return 'run';
  if (n.startsWith('dalle') || n.includes('image')) return 'image';
  if (n.startsWith('browser') || n.startsWith('web') || n.includes('search')) return n.includes('file') ? 'search' : 'web';
  if (n.startsWith('myfiles') || n.startsWith('file_search')) return 'search';
  if (n.startsWith('canmore.create')) return 'write';
  if (n.startsWith('canmore')) return 'edit';
  if (n.startsWith('computer') || n.startsWith('operator')) return 'browser';
  if (n.startsWith('api_tool') || n.includes('mcp') || n.startsWith('connector')) return 'mcp';
  return 'other';
}

const HIDDEN_TYPES = new Set(['user_editable_context', 'model_editable_context']);
const NO_CHARS = new Set(['thoughts', 'reasoning_recap', 'system_error', 'tether_browsing_display', 'tether_quote', 'code', 'execution_output']);

function handleConv(c, ctx) {
  const st = ctx.state;
  const sid = String(c.conversation_id || c.id || '');
  const mapping = c.mapping;
  if (!sid || !mapping || typeof mapping !== 'object') {
    ctx.bad();
    return;
  }
  const convModel = cleanModel(c.default_model_slug);
  let lastT = Math.round(toMs(c.create_time)) || 0;
  let inTurn = false;
  let any = false;
  for (const node of mainPath(mapping, c.current_node)) {
    const m = node && node.message;
    if (!m || typeof m !== 'object') continue;
    const role = m.author && m.author.role;
    if (role !== 'user' && role !== 'assistant') continue;
    const meta = m.metadata && typeof m.metadata === 'object' ? m.metadata : {};
    const ct = (m.content && m.content.content_type) || '';
    if (meta.is_visually_hidden_from_conversation || meta.is_user_system_message || meta.is_contextual_answers_system_message || HIDDEN_TYPES.has(ct)) continue;
    let t = Math.round(toMs(m.create_time));
    if (!(t > 0)) t = lastT || Math.round(toMs(c.update_time)) || 0;
    if (!t) {
      ctx.bad();
      continue;
    }
    lastT = t;
    const mid = String(m.id || node.id || '');
    if (mid) {
      const h = h53(sid + ':' + mid);
      if (st.seen.has(h)) {
        inTurn = role === 'assistant';
        continue;
      }
      st.seen.add(h);
    }
    if (role === 'user') {
      inTurn = false;
      const { text, other } = partsText(m.content);
      if (!text.trim() && !other) continue;
      any = true;
      ctx.emit({ k: 'u', sid, t, text: text.trim() });
      continue;
    }
    const model = cleanModel(meta.model_slug) || cleanModel(meta.default_model_slug) || convModel;
    const rcp = m.recipient;
    let chars = 0;
    if (rcp && rcp !== 'all') {
      ctx.emit({ k: 't', sid, t, name: String(rcp).slice(0, 60), act: actOf(rcp) });
    } else if (!NO_CHARS.has(ct)) {
      chars = partsText(m.content).text.length;
    }
    if (!inTurn) {
      inTurn = true;
      any = true;
      ctx.emit({ k: 'a', sid, t, model, chars });
    } else if (chars) {
      ctx.emit({ k: 'a', more: true, sid, t, model, chars });
    }
  }
  if (any && typeof c.title === 'string' && c.title.trim()) ctx.emit({ k: 's', sid, t: lastT, title: c.title.trim() });
}

// 下载目录里 ChatGPT 导出包的名字：64 位十六进制 + 日期时间，或名字里直接带 chatgpt
const DL_NAME = /^([0-9a-f]{64}-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}.*|.*chatgpt.*)\.zip$/i;

export default {
  id: 'chatgpt',
  name: 'ChatGPT',
  full: 'ChatGPT 网页版（导出数据）',

  find(io) {
    return findExports(io, 'chatgpt', DL_NAME);
  },

  parse(file, ctx) {
    if (!ctx.state.seen) ctx.state.seen = new Set();
    return eachConversation(file, ctx, (c) => handleConv(c, ctx));
  },
};

export { mainPath };
