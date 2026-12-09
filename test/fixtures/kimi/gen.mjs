// 生成 Kimi Code 样例（人工编造）。用法：node test/fixtures/kimi/gen.mjs
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = path.join(here, 'home', '.kimi-code');
const T = 1780000000000;
const SID = 'session_11111111-2222-4333-8444-555555555555';
// 工作区目录名里故意放一段像密钥的东西：cwd 不能从它来
const sdir = path.join(base, 'sessions', 'wd_demo-sk_fake123', SID);

function write(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n');
}
const loop = (event, time) => ({ type: 'context.append_loop_event', event, time });
const usage = (i, o, cr, scope = 'turn') => ({ type: 'usage.record', model: 'kimi-code/k3-256k', usage: { inputOther: i, output: o, inputCacheRead: cr, inputCacheCreation: 0 }, usageScope: scope });

write(path.join(base, 'session_index.jsonl'), [{ sessionId: SID, sessionDir: `C:\\Users\\someone\\.kimi-code\\sessions\\wd_demo-sk_fake123\\${SID}`, workDir: 'D:/demo/idx' }]);
write(path.join(sdir, 'state.json'), [{ createdAt: '2026-05-28T20:26:40.000Z', title: '做一个待办应用', isCustomTitle: false, workDir: 'D:/demo/todo', agents: { main: { type: 'main' }, 'agent-0': { type: 'sub', parentAgentId: 'main' } } }]);

write(path.join(sdir, 'agents', 'main', 'wire.jsonl'), [
  { type: 'metadata', protocol_version: '1.4', created_at: T },
  { type: 'config.update', config: { system: '很长的系统提示' }, time: T + 1 },
  { type: 'turn.prompt', input: [{ type: 'text', text: '做一个待办应用' }], origin: { kind: 'user' }, time: T + 1000 },
  { type: 'context.append_message', message: { role: 'user', content: [{ type: 'text', text: '做一个待办应用' }], origin: { kind: 'user' } }, time: T + 1001 },
  { type: 'llm.request', kind: 'loop', model: 'k3-256k', modelAlias: 'kimi-code/k3-256k', turnStep: '0.1', time: T + 1002 },
  loop({ type: 'step.begin', turnId: '0', step: 1 }, T + 1003),
  loop({ type: 'content.part', turnId: '0', step: 1, part: { type: 'think', think: '想一想' } }, T + 2000),
  loop({ type: 'content.part', turnId: '0', step: 1, part: { type: 'text', text: '开始写。' } }, T + 2001),
  loop({ type: 'tool.call', turnId: '0', step: 1, toolCallId: 'tc1', name: 'Write', args: { path: 'D:/demo/todo/app.ts', content: 'a\nb' } }, T + 2002),
  loop({ type: 'tool.call', turnId: '0', step: 1, toolCallId: 'tc2', name: 'Bash', args: { command: 'npm test' } }, T + 2003),
  // 同一批令牌的三种汇总：step.end、usage.record(turn)、usage.record(session)，只认 turn
  loop({ type: 'step.end', turnId: '0', step: 1, usage: { inputOther: 100, output: 50, inputCacheRead: 900, inputCacheCreation: 0 } }, T + 3000),
  { ...usage(100, 50, 900), time: T + 3000 },
  loop({ type: 'tool.result', toolCallId: 'tc1', result: { output: 'ok' } }, T + 3001),
  // 后台任务回灌：不是人说的
  { type: 'turn.steer', input: [{ type: 'text', text: '后台任务完成' }], origin: { kind: 'background_task', taskId: 'bash-1' }, time: T + 3500 },
  { type: 'turn.prompt', input: [{ type: 'text', text: '任务完成通知' }], origin: { kind: 'system_trigger' }, time: T + 3600 },
  'this line is broken {"type":"usage.record"',
  loop({ type: 'tool.call', turnId: '0', step: 2, toolCallId: 'tc3', name: 'Edit', args: { path: 'D:/demo/todo/app.ts', old_string: 'a', new_string: 'x\ny\nz' } }, T + 4000),
  { ...usage(20, 10, 1000), time: T + 4500 },
  { ...usage(120, 60, 1900, 'session'), time: T + 4600 },
  // 人在运行中追加一句
  { type: 'turn.steer', input: [{ type: 'text', text: '用绿色' }], origin: { kind: 'user' }, time: T + 5000 },
  { ...usage(5, 5, 0), time: T + 6000 },
]);

write(path.join(sdir, 'agents', 'agent-0', 'wire.jsonl'), [
  { type: 'metadata', protocol_version: '1.4', created_at: T + 2500 },
  { type: 'turn.prompt', input: [{ type: 'text', text: '主代理派来的任务' }], origin: { kind: 'system_trigger' }, time: T + 2500 },
  loop({ type: 'tool.call', toolCallId: 'stc1', name: 'Grep', args: { pattern: 'todo' } }, T + 2600),
  { ...usage(300, 7, 0), time: T + 2700 },
]);

// 空会话：只有元数据
const empty = path.join(base, 'sessions', 'wd_demo-sk_fake123', 'session_empty');
write(path.join(empty, 'state.json'), [{ title: '', workDir: 'D:/demo/todo' }]);
write(path.join(empty, 'agents', 'main', 'wire.jsonl'), [{ type: 'metadata', protocol_version: '1.4', created_at: T }]);
console.log('ok');
