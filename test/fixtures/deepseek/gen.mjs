// 生成 DeepSeek 样例（人工编造）。用法：node test/fixtures/deepseek/gen.mjs
// 每几行压成一个 zstd 帧接在一起，模拟应用「边写边压」的多帧文件。
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'home', '.dsh', 'sessions');
const T = 1780000000000;

function write(dir, lines, perFrame = 3) {
  const d = path.join(root, dir);
  fs.mkdirSync(d, { recursive: true });
  const frames = [];
  for (let i = 0; i < lines.length; i += perFrame) {
    const chunk = lines.slice(i, i + perFrame).map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join('');
    frames.push(zlib.zstdCompressSync(Buffer.from(chunk)));
  }
  fs.writeFileSync(path.join(d, 'session.v4.jsonl.zstd'), Buffer.concat(frames));
}

const sidA = 'session-11111111-aaaa-4aaa-8aaa-000000000001';
const userMsg = { content: [{ type: 'text', text: '帮我写一个计算器' }], source: { kind: 'user', rpcId: 'r1' }, role: 'user', id: 'u-1' };
write('--D-demo-calc--/' + sidA, [
  { type: 'session', version: 4, id: sidA, createdAt: T, cwd: 'D:\\demo\\calc', delegationDepth: 0, agentPreset: 'standard' },
  { type: 'permission/preset', seq: 0, time: T + 1, data: { preset: 'workspace-write' } },
  { type: 'agent/inbox/spliced', seq: 1, time: T + 1000, data: { target: 'next-turn', inserted: [userMsg] } },
  { type: 'turn/start', seq: 2, time: T + 1001, data: { turn: 1 } },
  { type: 'request/header', seq: 3, time: T + 1002, data: { tools: ['很大的一段工具定义'] } },
  { type: 'system/message', seq: 4, time: T + 1003, data: { content: [{ type: 'text', text: 'You are an AI agent' }] } },
  { type: 'user/message', seq: 5, time: T + 1004, data: { content: [{ type: 'text', text: '现在是 2026 年' }], source: { kind: 'time-context' }, role: 'user', id: 'sys-1' } },
  { type: 'user/message', seq: 6, time: T + 1005, data: userMsg },
  { type: 'user/message', seq: 7, time: T + 1006, data: { content: [{ type: 'text', text: '技能目录…' }], source: { kind: 'skill-catalog' }, role: 'user', id: 'sys-2' } },
  { type: 'session/title', seq: 8, time: T + 1007, data: { title: '帮我写一个计算器', source: { kind: 'fallback' } } },
  {
    type: 'assistant/message', seq: 9, time: T + 5000,
    data: { turn: 1, step: 1, message: { role: 'assistant', id: 'a-1', content: [{ type: 'reasoning', text: '想一想' }, { type: 'tool-call', id: 'c1', name: 'write', arguments: '{}' }], source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-flash' } }, usage: { inputTokens: 1000, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1050 } },
  },
  { type: 'tool/call', seq: 10, time: T + 5001, data: { turn: 1, step: 1, callId: 'c1', name: 'write', arguments: JSON.stringify({ file_path: 'D:\\demo\\calc\\calc.py', content: 'a\nb\nc' }) } },
  { type: 'tool/result', seq: 11, time: T + 5002, data: { message: { content: [{ type: 'text', text: 'ok' }], isError: false } } },
  '{"type":"user/message","seq":11.5, 这一行写坏了',
  {
    type: 'assistant/message', seq: 12, time: T + 9000,
    data: { turn: 1, step: 2, message: { role: 'assistant', id: 'a-2', content: [{ type: 'reasoning', text: '' }, { type: 'tool-call', id: 'c2', name: 'pwsh', arguments: '{}' }, { type: 'tool-call', id: 'c3', name: 'edit', arguments: '{}' }], source: { kind: 'model', model: 'deepseek-flash' } }, usage: { inputTokens: 200, outputTokens: 80, cacheReadTokens: 900, cacheWriteTokens: 0, totalTokens: 1180 } },
  },
  { type: 'tool/call', seq: 13, time: T + 9001, data: { callId: 'c2', name: 'pwsh', arguments: JSON.stringify({ command: 'python calc.py', description: '跑一下' }) } },
  { type: 'tool/call', seq: 14, time: T + 9002, data: { callId: 'c3', name: 'edit', arguments: JSON.stringify({ file_path: 'D:\\demo\\calc\\calc.py', old_string: 'a', new_string: 'x\ny' }) } },
  {
    type: 'assistant/message', seq: 15, time: T + 12000,
    data: { turn: 1, step: 3, message: { role: 'assistant', id: 'a-3', content: [{ type: 'reasoning', text: '' }, { type: 'text', text: '写好了。' }], source: { kind: 'model', model: 'deepseek-flash' } }, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 1100, cacheWriteTokens: 0, totalTokens: 1115 } },
  },
  { type: 'session/title', seq: 16, time: T + 12001, data: { title: '计算器小程序', source: { kind: 'provider' } } },
  { type: 'turn/end', seq: 17, time: T + 12002, data: { turn: 1, reason: { kind: 'completed' } } },
  { type: 'session/end-seed', seq: 18, time: T + 86400000, data: {} },
]);

// 空会话：只有会话头和权限事件
const sidB = 'session-22222222-bbbb-4bbb-8bbb-000000000002';
write('--D-demo-calc--/' + sidB, [
  { type: 'session', version: 4, id: sidB, createdAt: T + 3600000, cwd: 'D:\\demo\\calc', delegationDepth: 0 },
  { type: 'permission/preset', seq: 0, time: T + 3600001, data: { preset: 'workspace-write' } },
]);

// 子代理会话
const sidC = 'session-33333333-cccc-4ccc-8ccc-000000000003';
write('--D-demo-calc--/' + sidC, [
  { type: 'session', version: 4, id: sidC, createdAt: T + 6000, cwd: 'D:\\demo\\calc', delegationDepth: 1 },
  { type: 'user/message', seq: 0, time: T + 6001, data: { content: [{ type: 'text', text: '主代理派的任务' }], source: { kind: 'user' }, role: 'user', id: 'su-1' } },
  { type: 'assistant/message', seq: 1, time: T + 7000, data: { message: { role: 'assistant', id: 'sa-1', content: [{ type: 'text', text: '好' }], source: { model: 'deepseek-flash' } }, usage: { inputTokens: 300, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0 } } },
  { type: 'tool/call', seq: 2, time: T + 7001, data: { callId: 's1', name: 'grep', arguments: JSON.stringify({ pattern: 'x', path: '.' }) } },
]);
console.log('ok');
