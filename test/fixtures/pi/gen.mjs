// 生成 Pi 样例会话（人工编造，照官方 docs/session-format.md 的写法）。用法：node test/fixtures/pi/gen.mjs
// 覆盖：会话头、系统消息、人话、技能展开、工具调用（write / bash / edit / read）、报错占位、换模型、同文件分支、
//      usage 行、压缩摘要的用量、toolResult 里的用量、扩展注入消息、人自己跑的命令、会话名、坏行、
//      /fork 出来的文件（抄原会话的行）、第 1 版没有 id 的老文件（放在 PI_CODING_AGENT_SESSION_DIR 指的目录）。
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sessions = path.join(here, 'home', '.pi', 'agent', 'sessions');
fs.rmSync(path.join(here, 'home'), { recursive: true, force: true });
fs.rmSync(path.join(here, 'custom'), { recursive: true, force: true });

const T = Date.parse('2026-03-01T08:00:00.000Z');
const iso = (dt) => new Date(T + dt).toISOString();
const j = JSON.stringify;
const usage = (input, output, cacheRead = 0, cacheWrite = 0, extra = {}) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
  totalTokens: input + output + cacheRead + cacheWrite,
  cost: { input: 0.001, output: 0.002, cacheRead: 0, cacheWrite: 0, total: 0.003 },
  ...extra,
});
const msg = (id, parentId, dt, message) => ({ type: 'message', id, parentId, timestamp: iso(dt), message: { timestamp: T + dt, ...message } });
const write = (file, lines) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : j(l))).join('\n') + '\n');
};

// ---- 会话 A：D:\demo\game ----
const SID_A = '11111111-aaaa-4aaa-8aaa-000000000001';
const A = [
  { type: 'session', version: 3, id: SID_A, timestamp: iso(0), cwd: 'D:\\demo\\game' },
  msg('a0000001', null, 100, { role: 'system', content: '', sections: { preamble: 'You are an expert coding assistant.' }, toolsAdded: [{ name: 'read', description: '', parameters: {} }] }),
  msg('a0000002', 'a0000001', 1000, { role: 'user', content: '做个贪吃蛇' }),
  msg('a0000003', 'a0000002', 2000, {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '先写文件' },
      { type: 'text', text: '好的。' },
      { type: 'toolCall', id: 'call_1', name: 'write', arguments: { path: 'snake.js', content: 'a\nb\nc' } },
    ],
    api: 'anthropic-messages',
    provider: 'anthropic',
    model: 'claude-sonnet-4-5',
    usage: usage(1000, 300, 200, 50, { cacheWrite1h: 20 }),
    stopReason: 'toolUse',
  }),
  msg('a0000004', 'a0000003', 2500, { role: 'toolResult', toolCallId: 'call_1', toolName: 'write', content: [{ type: 'text', text: 'ok' }], isError: false }),
  msg('a0000005', 'a0000004', 3000, {
    role: 'assistant',
    content: [
      { type: 'toolCall', id: 'call_2', name: 'bash', arguments: { command: 'node snake.js' } },
      { type: 'toolCall', id: 'call_3', name: 'edit', arguments: { path: 'snake.js', edits: [{ oldText: 'a', newText: 'x\ny' }, { oldText: 'b\nc', newText: 'z' }] } },
    ],
    api: 'anthropic-messages',
    provider: 'anthropic',
    model: 'claude-sonnet-4-5',
    usage: usage(100, 50, 1200),
    stopReason: 'toolUse',
  }),
  // 工具内部又调了一次模型
  msg('a0000006', 'a0000005', 3500, { role: 'toolResult', toolCallId: 'call_3', toolName: 'edit', content: [], isError: false, usage: usage(40, 4) }),
  { type: 'custom_message', id: 'a0000007', parentId: 'a0000006', timestamp: iso(3600), customType: 'my-extension', content: '注入的上下文', display: false },
  msg('a0000008', 'a0000007', 4000, { role: 'user', content: [{ type: 'text', text: '<skill name="tidy" location="/skills/tidy/SKILL.md">\nReferences are relative to /skills/tidy.\n\n整理代码的步骤……\n</skill>\n\n顺便加个计分' }] }),
  // 报错：没有令牌也没有内容，不算回复
  msg('a0000009', 'a0000008', 5000, { role: 'assistant', content: [], api: 'anthropic-messages', provider: 'anthropic', model: 'claude-sonnet-4-5', usage: usage(0, 0), stopReason: 'error', errorMessage: '529 overloaded' }),
  { type: 'model_change', id: 'a0000010', parentId: 'a0000009', timestamp: iso(5500), provider: 'openai', modelId: 'gpt-5.5' },
  msg('a0000011', 'a0000010', 6000, {
    role: 'assistant',
    content: [{ type: 'toolCall', id: 'call_4', name: 'read', arguments: { path: 'snake.js' } }, { type: 'text', text: '加好了' }],
    api: 'openai-responses',
    provider: 'openai',
    model: 'gpt-5.5',
    usage: usage(500, 20, 0, 0, { reasoning: 10 }),
    stopReason: 'stop',
  }),
  // 同一个文件里的另一条分支：从第一句之后重新问
  msg('a0000012', 'a0000003', 7000, { role: 'user', content: '换个思路' }),
  msg('a0000013', 'a0000012', 8000, { role: 'assistant', content: [{ type: 'text', text: '好' }], api: 'openai-responses', provider: 'openai', model: 'gpt-5.5', usage: usage(30, 3), stopReason: 'stop' }),
  { type: 'branch_summary', id: 'a0000014', parentId: 'a0000013', timestamp: iso(8500), fromId: 'a0000011', summary: '前一条分支……', usage: usage(70, 7) },
  { type: 'usage', id: 'a0000015', parentId: 'a0000014', timestamp: iso(9000), kind: 'cache_warm', provider: 'anthropic', model: 'claude-sonnet-4-5', usage: usage(0, 0, 5000) },
  { type: 'compaction', id: 'a0000016', parentId: 'a0000015', timestamp: iso(9500), summary: '用户在做贪吃蛇……', firstKeptEntryId: 'a0000012', tokensBefore: 50000, usage: usage(3000, 400) },
  msg('a0000017', 'a0000016', 10000, { role: 'bashExecution', command: 'git status', output: '', exitCode: 0, cancelled: false, truncated: false }),
  { type: 'label', id: 'a0000018', parentId: 'a0000017', timestamp: iso(10500), targetId: 'a0000002', label: 'checkpoint-1' },
  { type: 'session_info', id: 'a0000019', parentId: 'a0000018', timestamp: iso(11000), name: '贪吃蛇' },
  '{"type":"message","id":"a0000020",', // 写到一半的坏行
];
write(path.join(sessions, '--D--demo-game--', '2026-03-01T08-00-00-000Z_' + SID_A + '.jsonl'), A);

// ---- 会话 B：从 A 分叉出来，抄了 A 的前几行，再接着问 ----
const SID_B = '22222222-bbbb-4bbb-8bbb-000000000002';
const B = [
  { type: 'session', version: 3, id: SID_B, timestamp: iso(86400000), cwd: 'D:\\demo\\fork', parentSession: 'C:\\Users\\demo\\.pi\\agent\\sessions\\--D--demo-game--\\2026-03-01T08-00-00-000Z_' + SID_A + '.jsonl' },
  ...A.slice(1, 4),
  msg('b0000001', 'a0000003', 86400000 + 1000, { role: 'user', content: '再分叉一下' }),
  msg('b0000002', 'b0000001', 86400000 + 2000, { role: 'assistant', content: [{ type: 'text', text: '行' }], api: 'anthropic-messages', provider: 'anthropic', model: 'claude-sonnet-4-5', usage: usage(10, 5), stopReason: 'stop' }),
];
write(path.join(sessions, '--D--demo-fork--', '2026-03-02T08-00-00-000Z_' + SID_B + '.jsonl'), B);

// ---- 会话 C：第 1 版的老文件（没有 id、parentId），放在自定义会话目录里（平的，不分子目录） ----
const SID_C = '33333333-cccc-4ccc-8ccc-000000000003';
const TC = Date.parse('2026-04-01T10:00:00.000Z');
write(path.join(here, 'custom', '2026-04-01T10-00-00-000Z_' + SID_C + '.jsonl'), [
  { type: 'session', id: SID_C, timestamp: new Date(TC).toISOString(), cwd: '/home/demo/notes' },
  { type: 'message', timestamp: new Date(TC + 1000).toISOString(), message: { role: 'user', content: 'hello', timestamp: TC + 1000 } },
  { type: 'message', timestamp: new Date(TC + 2000).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'hi!' }], provider: 'anthropic', model: 'claude-haiku-4-5', usage: usage(9, 3), stopReason: 'stop', timestamp: TC + 2000 } },
]);

// 登录和设置文件：读取器绝不能碰（测试里检查它没被当成会话）
fs.writeFileSync(path.join(here, 'home', '.pi', 'agent', 'auth.json'), j({ note: '登录文件占位' }));
console.log('ok');
