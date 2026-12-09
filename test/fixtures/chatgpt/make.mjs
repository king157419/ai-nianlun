// 生成 ChatGPT 导出样例（全部人工编造）。用法：node test/fixtures/chatgpt/make.mjs
// 产物：
//   chatgpt-export-2026-03.zip          主样例（deflate，带 chat.html、user.json 等无关文件）
//   chatgpt-export-split-zip64.zip      更新的一份导出：拆成 conversations-000/001.json，zip64 + 数据描述符
//   unzipped/conversations.json         主样例解压后的样子
// 结构照社区资料：数组 → 会话 { id, title, create_time, update_time, mapping, current_node }。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from './zipwrite.mjs';


// node --test 会把 test/ 下所有 .mjs 都当测试跑；生成脚本只在手动运行时干活，免得测试途中改写样例
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const here = path.dirname(fileURLToPath(import.meta.url));
const S = Date.UTC(2026, 2, 10, 2, 0, 0) / 1000; // 秒
const m = 60;

// 用 [id, parent, message] 列表搭出 mapping（自动补 children）
function tree(list) {
  const map = {};
  for (const [id, parent, message] of list) map[id] = { id, message: message || null, parent: parent || null, children: [] };
  for (const [id, parent] of list) if (parent && map[parent]) map[parent].children.push(id);
  return map;
}
const msg = (id, role, t, content, extra = {}) => ({
  id,
  author: { role, name: null, metadata: {} },
  create_time: t,
  update_time: null,
  content,
  status: 'finished_successfully',
  end_turn: role === 'assistant' ? true : null,
  weight: 1,
  metadata: {},
  recipient: 'all',
  ...extra,
});
const text = (s) => ({ content_type: 'text', parts: [s] });

// 会话 1：系统消息、自定义指令（隐藏）、编辑重发分支、重新生成分支、联网工具
const conv1Nodes = [
  ['root', null, null],
  ['sys', 'root', msg('sys', 'system', null, text(''), { metadata: { is_visually_hidden_from_conversation: true } })],
  ['ctx', 'sys', msg('ctx', 'user', S, { content_type: 'user_editable_context', user_profile: '我是学生', user_instructions: '用中文' }, { metadata: { is_visually_hidden_from_conversation: true } })],
  ['u1', 'ctx', msg('u1', 'user', S + 1 * m + 0.123, text('帮我规划东京三日游'))],
  ['a1', 'u1', msg('a1', 'assistant', S + 2 * m + 0.5, text('第一天：浅草……'), { metadata: { model_slug: 'gpt-4o', default_model_slug: 'auto' } })],
  // 被编辑掉的旧提问和它的回答（不在当前分支）
  ['u2old', 'a1', msg('u2old', 'user', S + 3 * m, text('改成京都'))],
  ['a2old', 'u2old', msg('a2old', 'assistant', S + 4 * m, text('京都三日……'), { metadata: { model_slug: 'gpt-4o' } })],
  // 当前分支
  ['u2', 'a1', msg('u2', 'user', S + 5 * m, text('改成大阪'))],
  ['a2tool', 'u2', msg('a2tool', 'assistant', S + 6 * m, { content_type: 'code', language: 'unknown', text: '{"query":"大阪 景点"}' }, { recipient: 'web.run', metadata: { model_slug: 'gpt-4o' } })],
  ['tool1', 'a2tool', msg('tool1', 'tool', S + 6 * m + 5, { content_type: 'tether_browsing_display', result: '搜索结果' }, { author: { role: 'tool', name: 'web.run' } })],
  ['a2', 'tool1', msg('a2', 'assistant', S + 7 * m, text('大阪三日：道顿堀……'), { metadata: { model_slug: 'gpt-4o' } })],
  // 重新生成的另一版回答（不在当前分支）
  ['a2regen', 'tool1', msg('a2regen', 'assistant', S + 8 * m, text('另一版大阪行程'), { metadata: { model_slug: 'gpt-4o' } })],
];
const conv1 = { id: 'c-1', conversation_id: 'c-1', title: '旅行计划', create_time: S, update_time: S + 8 * m, mapping: tree(conv1Nodes), current_node: 'a2', default_model_slug: 'gpt-4o' };

// 会话 2：没有 current_node（取最晚叶子）；只发图片的提问；思考块不计字数；缺 create_time 的消息
const conv2 = {
  id: 'c-2',
  title: '看图',
  create_time: S + 60 * m,
  update_time: S + 70 * m,
  mapping: tree([
    ['r', null, null],
    ['u1', 'r', msg('c2u1', 'user', S + 61 * m, { content_type: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer', asset_pointer: 'file-service://file-xxx', width: 100, height: 100 }] })],
    ['a1t', 'u1', msg('c2a1t', 'assistant', S + 62 * m, { content_type: 'thoughts', thoughts: [{ summary: '看看图', content: '……' }] }, { metadata: { model_slug: 'o3' } })],
    ['a1', 'a1t', msg('c2a1', 'assistant', null, text('这是一只猫。'), { metadata: { model_slug: 'o3' } })],
    ['u2', 'a1', msg('c2u2', 'user', S + 64 * m, { content_type: 'multimodal_text', parts: ['什么品种？', { content_type: 'image_asset_pointer', asset_pointer: 'x' }] })],
    ['a2', 'u2', msg('c2a2', 'assistant', S + 65 * m, text('像英短。'), { metadata: { model_slug: 'o3' } })],
  ]),
};

// 会话 3：坏的（没有 mapping）
const conv3 = { id: 'c-3', title: '坏会话', create_time: S };

// 会话 4：跑代码和画图
const conv4 = {
  id: 'c-4',
  title: '画个图表',
  create_time: S + 120 * m,
  mapping: tree([
    ['r', null, null],
    ['u1', 'r', msg('c4u1', 'user', S + 121 * m, text('把这组数画成柱状图'))],
    ['a1', 'u1', msg('c4a1', 'assistant', S + 122 * m, { content_type: 'code', language: 'python', text: 'import matplotlib' }, { recipient: 'python', metadata: { model_slug: 'gpt-4o' } })],
    ['t1', 'a1', msg('c4t1', 'tool', S + 122 * m + 3, { content_type: 'execution_output', text: 'ok' }, { author: { role: 'tool', name: 'python' } })],
    ['a2', 't1', msg('c4a2', 'assistant', S + 123 * m, text('画好了。'), { metadata: { model_slug: 'gpt-4o' } })],
    ['u2', 'a2', msg('c4u2', 'user', S + 124 * m, text('再配张插画'))],
    ['a3', 'u2', msg('c4a3', 'assistant', S + 125 * m, { content_type: 'text', parts: ['{"prompt":"柱状图插画"}'] }, { recipient: 'dalle.text2im', metadata: { model_slug: 'gpt-4o' } })],
  ]),
  current_node: 'a3',
};

const main = [conv1, conv2, conv3, conv4];
const mainJSON = JSON.stringify(main);

fs.mkdirSync(path.join(here, 'unzipped'), { recursive: true });
fs.writeFileSync(path.join(here, 'unzipped', 'conversations.json'), mainJSON);
fs.writeFileSync(
  path.join(here, 'chatgpt-export-2026-03.zip'),
  makeZip([
    { name: 'chat.html', data: '<html>本地查看器</html>' },
    { name: 'conversations.json', data: mainJSON },
    { name: 'user.json', data: JSON.stringify({ id: 'user-x', email: 'nobody@example.invalid' }) },
    { name: 'message_feedback.json', data: '[]', method: 0 },
  ])
);

// 更新的一份导出：会话 1 多了一轮；新会话 5；拆成两个分片
const conv1b = JSON.parse(JSON.stringify(conv1));
const more = tree([
  ['u3', 'a2', msg('u3', 'user', S + 9 * m, text('预算多少'))],
  ['a3', 'u3', msg('a3', 'assistant', S + 10 * m, text('大约五千元。'), { metadata: { model_slug: 'gpt-4.1' } })],
]);
Object.assign(conv1b.mapping, more);
conv1b.mapping.a2.children.push('u3');
conv1b.current_node = 'a3';
const conv5 = {
  id: 'c-5',
  title: '新会话',
  create_time: S + 200 * m,
  mapping: tree([
    ['r', null, null],
    ['u1', 'r', msg('c5u1', 'user', S + 201 * m, text('你好'))],
    ['a1', 'u1', msg('c5a1', 'assistant', S + 202 * m, text('你好！'), { metadata: { model_slug: 'gpt-5' } })],
  ]),
  current_node: 'a1',
};
fs.writeFileSync(
  path.join(here, 'chatgpt-export-split-zip64.zip'),
  makeZip(
    [
      { name: 'export/conversations-000.json', data: JSON.stringify([conv1b]) },
      { name: 'export/conversations-001.json', data: JSON.stringify([conv5]) },
      { name: 'export/chat.html', data: '<html></html>' },
    ],
    { zip64: true, descriptor: true }
  )
);
console.log('chatgpt 样例已生成：', here);
