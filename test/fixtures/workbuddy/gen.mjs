// 生成 WorkBuddy 样例（人工编造）。用法：node test/fixtures/workbuddy/gen.mjs
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const proj = path.join(here, 'home', '.workbuddy', 'projects', 'd-demo-shop');
const T = 1780000000000;
const SID = 'aaaaaaaa-1111-4111-8111-000000000001';
const cwd = 'd:\\demo\\shop';

function write(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n');
}

const usage = (p, c, hit) => ({ prompt_tokens: p, completion_tokens: c, total_tokens: p + c, prompt_cache_hit_tokens: hit, prompt_cache_miss_tokens: p - hit, credit: 1.2 });
const pd = (req, mid, step, extra = {}) => ({ conversationRequestId: req, messageId: mid, stepSeq: step, model: 'kimi-k3.1-pro', requestModelName: 'Kimi-K3.1-Pro', agent: 'cli', ...extra });

write(path.join(proj, SID + '.jsonl'), [
  { type: 'session-meta', id: 'm0', sessionId: SID, timestamp: T, meta: { 'codebuddy.ai/hostKind': 'unopted' } },
  // 第一句：系统提醒包着，真话在 user_query 里
  { id: 'u1', timestamp: T + 1000, type: 'message', role: 'user', content: [{ type: 'input_text', text: '<system-reminder><user_info>OS: Windows</user_info></system-reminder>\n<user_query>做一个网店首页</user_query>' }], providerData: { startsNewUserRequest: true, agent: 'cli', conversationRequestId: 'req1' }, sessionId: SID, cwd },
  { type: 'file-history-snapshot', timestamp: T + 1001, messageId: 'u1', snapshot: { trackedFileBackups: {} }, cwd },
  { id: 'ti', timestamp: T + 1500, type: 'ai-title', aiTitle: '网店首页', sessionId: SID, cwd },
  // 第一步：reasoning + message + function_call 共用 messageId，用量挂在 function_call 上
  { id: 'r1', timestamp: T + 2000, type: 'reasoning', providerData: pd('req1', 'step1', 1), rawContent: [{ type: 'reasoning_text', text: '想想' }], sessionId: SID, cwd },
  { id: 'a1', timestamp: T + 2001, type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '好的，开始。' }], providerData: pd('req1', 'step1', 1), sessionId: SID, cwd },
  { id: 'f1', timestamp: T + 2002, type: 'function_call', name: 'Write', callId: 'Write_0_1', arguments: JSON.stringify({ file_path: 'd:\\demo\\shop\\index.html', content: '<html>\n</html>' }), providerData: pd('req1', 'step1', 1, { rawUsage: usage(1000, 100, 600) }), sessionId: SID, cwd },
  { id: 'f2', timestamp: T + 2003, type: 'function_call', name: 'Bash', callId: 'Bash_1_1', arguments: JSON.stringify({ command: 'python -m http.server', description: '起服务' }), providerData: pd('req1', 'step1', 1, { rawUsage: usage(1000, 100, 600) }), sessionId: SID, cwd },
  { id: 'fr1', timestamp: T + 2100, type: 'function_call_result', name: 'Write', callId: 'Write_0_1', status: 'completed', output: { type: 'text', text: 'ok' }, providerData: pd('req1', 'step1', 1), sessionId: SID, cwd },
  // 第二步：用量在 message 行上
  { id: 'a2', timestamp: T + 3000, type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '完成' }], providerData: pd('req1', 'step2', 2, { rawUsage: usage(1200, 20, 1100) }), sessionId: SID, cwd },
  // 后台任务完成通知：伪用户消息
  { id: 'n1', timestamp: T + 4000, type: 'message', role: 'user', content: [{ type: 'input_text', text: '<task-notification><status>completed</status></task-notification>' }], providerData: { isMeta: true, agent: 'cli', conversationRequestId: 'req1' }, sessionId: SID, cwd },
  // 系统提醒：startsNewUserRequest=false
  { id: 'n2', timestamp: T + 4100, type: 'message', role: 'user', content: [{ type: 'input_text', text: '<system-reminder>记得更新待办</system-reminder>' }], providerData: { isMeta: true, startsNewUserRequest: false, agent: 'cli', conversationRequestId: 'req1' }, sessionId: SID, cwd },
  // 断网占位：不算回复
  { id: 'e1', timestamp: T + 4200, type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'aborted' }], status: 'incomplete', providerData: { skipRun: true, error: { code: 'ECONNRESET', message: 'aborted' }, agent: 'cli', conversationRequestId: 'req1' }, sessionId: SID, cwd },
  { id: 'cu', timestamp: T + 4300, type: 'credit-usage', providerData: { conversationRequestId: 'req1', credit: 3.14 }, cwd },
  'this line is broken {',
  // 压缩摘要：里面也有 user_query，但不是人新说的
  { id: 's1', timestamp: T + 5000, type: 'message', role: 'user', content: [{ type: 'input_text', text: '<cb_summary><previous_user_message><user_query>做一个网店首页</user_query></previous_user_message></cb_summary>' }], providerData: { isSummary: true, skipRun: true, conversationRequestId: 'req2' }, sessionId: SID, cwd },
  // 第二句
  { id: 'u2', timestamp: T + 6000, type: 'message', role: 'user', content: [{ type: 'input_text', text: '<system-reminder><current_time>今天</current_time></system-reminder><user_query>按钮改成绿色</user_query>' }], providerData: { startsNewUserRequest: true, agent: 'cli', conversationRequestId: 'req2' }, sessionId: SID, cwd },
  { id: 'f3', timestamp: T + 7000, type: 'function_call', name: 'Edit', callId: 'Edit_0_2', arguments: JSON.stringify({ file_path: 'd:\\demo\\shop\\style.css', old_string: 'red', new_string: 'green\n/* ok */' }), providerData: pd('req2', 'step3', 1, { model: 'hy4-free', rawUsage: usage(500, 30, 0) }), sessionId: SID, cwd },
]);

// 子代理
write(path.join(proj, SID, 'subagents', 'agent-bbbbbbbb.jsonl'), [
  { id: 'su', timestamp: T + 2500, type: 'message', role: 'user', content: [{ type: 'input_text', text: '查一下资料' }], providerData: { conversationRequestId: 'sreq', rootRequestId: 'req1', agent: 'Explore' }, sessionId: 'x', cwd },
  { id: 'sf', timestamp: T + 2600, type: 'function_call', name: 'Read', callId: 'Read_0_9', arguments: JSON.stringify({ file_path: 'd:\\demo\\shop\\index.html' }), providerData: { conversationRequestId: 'sreq', messageId: 'sstep', model: 'hy4-free', rawUsage: usage(300, 10, 0), agent: 'Explore' }, sessionId: 'x', cwd },
]);
// 工具输出缓存：不是会话
write(path.join(proj, SID, 'tool-results', 'Bash_1_1-render.txt'), ['不是 JSONL']);
console.log('ok');
