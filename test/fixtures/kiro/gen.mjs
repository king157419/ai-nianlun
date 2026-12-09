// 生成 Kiro 样例（人工编造）。用法：node test/fixtures/kiro/gen.mjs
// 一个会话里四次执行：成功（两步模型 + 一次命令）、失败（缺登录）、中止、重发后成功；外加一个工作区索引文件。
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'home', 'appdata', 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent', 'default');
const ws = path.join(dir, '0123456789abcdef0123456789abcdef');
fs.mkdirSync(ws, { recursive: true });
const T = 1780000000000;
const CS = 'chat-1111';
const u = (text) => ({ role: 'user', content: [{ type: 'text', text }] });
const asst = { role: 'assistant', content: [{ type: 'executionLog', text: '…' }] };
const act = (actionType, actionState, emittedAt, extra = {}) => ({ type: 'AgentExecutionAction', actionType, actionState, emittedAt, chatSessionId: CS, ...extra });

function exec(name, o) {
  fs.writeFileSync(path.join(ws, name), JSON.stringify({ workflowType: 'chat-agent', autonomyMode: 'Autopilot', chatSessionId: CS, context: { messages: [] }, ...o }));
}

exec('aaaa0001', {
  executionId: 'e1', status: 'succeed', startTime: T, endTime: T + 20000,
  input: { data: { messages: [u('看看这个文件')], chatSessionId: CS } },
  actions: [
    act('intentClassification', 'Success', T + 100),
    act('model', 'Success', T + 1000, { endTime: T + 1000 }),
    act('runCommand', 'Error', T + 2000, { input: { command: 'type D:\\demo\\a.cpp' } }),
    act('model', 'Success', T + 5000, { endTime: T + 5000 }),
    act('say', 'Success', T + 6000, { output: { message: '这是一个排序程序。' } }),
  ],
  usageSummary: [{ unit: 'credit', usage: 0.05 }],
});
exec('aaaa0002', {
  executionId: 'e2', status: 'failed', startTime: T + 86400000, endTime: T + 86400050,
  input: { data: { messages: [u('看看这个文件'), asst, u('再解释一下')], chatSessionId: CS } },
  actions: [act('intentClassification', 'Success', T + 86400010), act('model', 'Error', T + 86400020), act('displayError', 'Error', T + 86400030)],
  result: { status: 'fault', errorMessage: 'No valid token found' },
});
exec('aaaa0003', {
  executionId: 'e3', status: 'aborted', startTime: T + 86460000, endTime: T + 86462000,
  input: { data: { messages: [u('看看这个文件'), asst, u('再解释一下'), asst, u('算了换个问题')], chatSessionId: CS } },
  actions: [act('intentClassification', 'Success', T + 86460100), act('model', 'Error', T + 86461000)],
});
// 重发同一句话：位置不同，照算一次；之前的几句不能再算
exec('aaaa0004', {
  executionId: 'e4', status: 'succeed', startTime: T + 86470000, endTime: T + 86475000,
  input: { data: { messages: [u('看看这个文件'), asst, u('再解释一下'), asst, u('算了换个问题'), asst, u('再解释一下')], chatSessionId: CS } },
  actions: [act('intentClassification', 'Success', T + 86470100), act('model', 'Success', T + 86472000, { endTime: T + 86472000 }), act('say', 'Success', T + 86473000, { output: { message: '好的' } })],
});
// 同一次执行的文件重复出现（比如被复制）：不能重复算人话
fs.copyFileSync(path.join(ws, 'aaaa0002'), path.join(ws, 'aaaa0002copy'));
// 工作区索引
fs.writeFileSync(path.join(dir, 'fedcba9876543210'), JSON.stringify({ executions: [{ executionId: 'e1', status: 'succeed' }], version: '2.0.0' }));
// 不是 JSON 的文件
fs.writeFileSync(path.join(ws, 'zzzz-broken'), '{broken');
console.log('ok');
