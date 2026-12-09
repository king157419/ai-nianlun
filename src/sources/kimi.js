// Kimi Code（月之暗面的命令行编程智能体）
// 记录位置：~/.kimi-code/sessions/<wd_工作区>/<会话uuid>/
//   state.json                       会话元数据：workDir、title、isCustomTitle、agents
//   agents/<代理>/wire.jsonl          每个代理一份逐事件日志；main 是主代理，agent-N 是子代理
//   ~/.kimi-code/session_index.jsonl 会话 → 工作目录的索引（state.json 缺 workDir 时用）
//   Windows 已验证；苹果、Linux 照同样的 ~/.kimi-code 写，未验证。
// wire.jsonl 每行一个 JSON，time 是毫秒。
// 坑（详见内部调查笔记）：
//   1. 令牌有三份重复的汇总：step.end.usage、usage.record(usageScope=turn)、usage.record(usageScope=session)。
//      只认 usageScope === 'turn' 的 usage.record（名字叫 turn，实际一步一条，和 step.end 一一对应），一条算一次回复。
//   2. turn.prompt 里 origin.kind === 'user' 才是人说的；system_trigger、background_task 是后台任务回灌。
//      运行中追加的 turn.steer 若 origin.kind === 'user' 也算人说的。
//   3. 子代理（agents/ 下不是 main 的目录）事件标 sub:true，不发 u。
//   4. 工作区目录名里可能夹带密钥片段，cwd 一律取 state.json 里的 workDir，不用目录名。
//   5. 标题常是整段提示词，统计层会截断；这里原样交出。
//   6. config.update、llm.tools_snapshot、tools.set_active_tools 体积大，字节层面跳过。

import fs from 'node:fs';
import path from 'node:path';
import { cleanModel, countLines, h53 } from '../core/util.js';
import { toMs } from '../core/time.js';
import { exists, listDirs, readJSON, statOf } from '../node/io.js';
import { eachLine } from '../node/lines.js';

const B = (s) => Buffer.from(s);
const KEEP = [B('"type":"turn.prompt"'), B('"type":"turn.steer"'), B('"type":"usage.record"'), B('"type":"context.append_loop_event"')];
const P_CALL = B('"type":"tool.call"');
const P_PART = B('"type":"content.part"');

function want(line) {
  const head = line.subarray(0, 48);
  if (head.indexOf(KEEP[3]) !== -1) {
    const h2 = line.subarray(0, 120);
    return h2.indexOf(P_CALL) !== -1 || h2.indexOf(P_PART) !== -1;
  }
  for (let i = 0; i < 3; i++) if (head.indexOf(KEEP[i]) !== -1) return true;
  return false;
}

function actOf(name) {
  switch (name) {
    case 'Read':
    case 'ReadMediaFile':
      return 'read';
    case 'Edit':
    case 'StrReplaceFile':
      return 'edit';
    case 'Write':
    case 'WriteFile':
      return 'write';
    case 'Bash':
    case 'Shell':
    case 'TaskOutput':
    case 'TaskStop':
      return 'run';
    case 'Grep':
    case 'Glob':
      return 'search';
    case 'FetchURL':
    case 'WebSearch':
    case 'SearchWeb':
      return 'web';
    case 'Agent':
    case 'AgentSwarm':
    case 'Task':
      return 'agent';
    case 'TodoList':
    case 'SetTodoList':
      return 'plan';
    case 'Skill':
      return 'skill';
  }
  if (/^mcp/i.test(name)) return 'mcp';
  return 'other';
}

function modelOf(m) {
  if (!m || typeof m !== 'string') return '';
  // kimi-code/k3-256k → k3-256k
  return cleanModel(m.includes('/') ? m.slice(m.lastIndexOf('/') + 1) : m);
}

function inputText(input) {
  if (typeof input === 'string') return input.trim();
  if (!Array.isArray(input)) return '';
  let s = '';
  for (const b of input) if (b && b.type === 'text' && typeof b.text === 'string') s += (s ? '\n' : '') + b.text;
  return s.trim();
}

export default {
  id: 'kimi',
  name: 'Kimi',
  full: 'Kimi Code',

  find(io) {
    const base = path.join(io.home, '.kimi-code');
    const root = path.join(base, 'sessions');
    if (!exists(root)) return [];
    // 索引：会话 id → 工作目录
    const idx = {};
    try {
      for (const line of fs.readFileSync(path.join(base, 'session_index.jsonl'), 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const o = JSON.parse(line);
          if (o && o.sessionId && o.workDir) idx[o.sessionId] = o.workDir;
        } catch {}
      }
    } catch {}
    const files = [];
    for (const wd of listDirs(root)) {
      for (const sdir of listDirs(wd)) {
        const sid = path.basename(sdir);
        const state = readJSON(path.join(sdir, 'state.json'), {}) || {};
        const cwd = state.workDir || idx[sid] || '';
        const title = typeof state.title === 'string' ? state.title.trim() : '';
        for (const adir of listDirs(path.join(sdir, 'agents'))) {
          const f = statOf(path.join(adir, 'wire.jsonl'));
          if (!f || f.dir) continue;
          const agent = path.basename(adir);
          f.sid = sid;
          f.cwd = cwd;
          f.sub = agent !== 'main';
          f.group = sid;
          if (!f.sub && title) {
            f.title = title;
            f.titleForce = !!state.isCustomTitle;
          }
          files.push(f);
        }
      }
    }
    return files;
  },

  parse(file, ctx) {
    const st = ctx.state;
    if (!st.seen) st.seen = new Set();
    const sid = file.sid || path.basename(path.dirname(path.dirname(path.dirname(file.path))));
    const sub = !!file.sub;
    const cwd = file.cwd || '';
    let chars = 0; // 还没归到哪次回复的正文字数
    let lastT = 0;
    let lastModel = '';
    const emit = ctx.emit;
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
        const t = toMs(o.time);
        if (!t) return;
        switch (o.type) {
          case 'turn.prompt':
          case 'turn.steer': {
            if (sub || !o.origin || o.origin.kind !== 'user') return;
            lastT = Math.max(lastT, t);
            emit({ k: 'u', sid, t, text: inputText(o.input), cwd });
            return;
          }
          case 'usage.record': {
            if (o.usageScope !== 'turn') return;
            const u = o.usage || {};
            const model = modelOf(o.model) || lastModel;
            if (model) lastModel = model;
            lastT = Math.max(lastT, t);
            emit({ k: 'a', sid, t, sub, cwd, model, in: u.inputOther || 0, out: u.output || 0, cr: u.inputCacheRead || 0, cw: u.inputCacheCreation || 0, chars });
            chars = 0;
            return;
          }
          case 'context.append_loop_event': {
            const e = o.event || {};
            if (e.type === 'content.part') {
              const p = e.part || {};
              if (p.type === 'text' && typeof p.text === 'string') chars += p.text.length;
              return;
            }
            if (e.type !== 'tool.call') return;
            const name = String(e.name || '');
            if (!name) return;
            const key = h53(sid + '\u0000' + (e.toolCallId || e.uuid || t + name));
            if (st.seen.has(key)) return;
            st.seen.add(key);
            const a = e.args && typeof e.args === 'object' ? e.args : {};
            const ev = { k: 't', sid, t, sub, cwd, name, act: actOf(name) };
            if (name === 'Edit' || name === 'StrReplaceFile') {
              ev.file = a.path || a.file_path;
              ev.add = countLines(a.new_string);
              ev.del = countLines(a.old_string);
              ev.edit = 1;
            } else if (name === 'Write' || name === 'WriteFile') {
              ev.file = a.path || a.file_path;
              ev.add = countLines(a.content);
              ev.edit = 1;
            } else if ((name === 'Bash' || name === 'Shell') && typeof a.command === 'string') {
              ev.cmd = a.command.slice(0, 80);
            }
            lastT = Math.max(lastT, t);
            emit(ev);
            return;
          }
        }
      },
      want,
      ctx.bytes
    );
    if (!ok) return;
    if (!sub && lastT && file.title) emit({ k: 's', sid, t: lastT, title: file.title, cwd, force: !!file.titleForce });
  },
};
