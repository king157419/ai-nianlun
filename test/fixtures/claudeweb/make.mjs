// 生成 Claude 网页版导出样例（全部人工编造）。用法：node test/fixtures/claudeweb/make.mjs
// 产物：
//   data-2026-03-10-12-00-00-batch-0000.zip   导出包（conversations.json + users.json + projects.json）
//   unzipped/conversations.json               解压后的样子
// users.json 里放的是假的邮箱，测试会确认读取器从没读它。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from '../chatgpt/zipwrite.mjs';


// node --test 会把 test/ 下所有 .mjs 都当测试跑；生成脚本只在手动运行时干活，免得测试途中改写样例
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const here = path.dirname(fileURLToPath(import.meta.url));
const T = Date.UTC(2026, 2, 10, 2, 0, 0);
const min = 60000;
const iso = (t) => new Date(t).toISOString().replace('Z', '000Z'); // 带微秒，照资料里的写法

const human = (uuid, t, text, extra = {}) => ({ uuid, sender: 'human', created_at: iso(t), updated_at: iso(t), text, content: [{ type: 'text', text, start_timestamp: iso(t), stop_timestamp: iso(t) }], attachments: [], files: [], ...extra });
const assistant = (uuid, t, content, extra = {}) => ({ uuid, sender: 'assistant', created_at: iso(t), updated_at: iso(t), text: '', content, attachments: [], files: [], ...extra });

const conversations = [
  // 会话 1：思考块、联网工具、只有附件的提问、老格式（只有 text 字段）的回答
  {
    uuid: 'cw-1',
    name: '写周报',
    summary: '',
    created_at: iso(T),
    updated_at: iso(T + 10 * min),
    account: { uuid: 'acct-x' },
    chat_messages: [
      human('m1', T + 1 * min, '帮我写本周周报'),
      assistant('m2', T + 2 * min, [
        { type: 'thinking', thinking: '先问问做了什么……' },
        { type: 'text', text: '先查一下格式。' },
        { type: 'tool_use', id: 't1', name: 'web_search', input: { query: '周报格式' } },
        { type: 'tool_result', name: 'web_search', is_error: false, content: [{ type: 'text', text: '结果' }] },
        { type: 'text', text: '周报如下……' },
      ]),
      human('m3', T + 3 * min, '', { content: [], attachments: [{ file_name: 'notes.txt', file_size: 120, file_type: 'text/plain', extracted_content: '本周做了 A、B' }] }),
      { uuid: 'm4', sender: 'assistant', created_at: iso(T + 4 * min), text: '根据附件补充了内容。', attachments: [], files: [] },
    ],
  },
  // 会话 2：空会话（跳过，不算会话）
  { uuid: 'cw-2', name: '空的', created_at: iso(T + 20 * min), updated_at: iso(T + 20 * min), chat_messages: [] },
  // 会话 3：带父指针的分支（编辑重发），只算最后那条分支
  {
    uuid: 'cw-3',
    name: '取名字',
    created_at: iso(T + 30 * min),
    updated_at: iso(T + 40 * min),
    chat_messages: [
      human('b1', T + 31 * min, '给猫取个名字', { parent_message_uuid: '00000000-0000-4000-8000-000000000000' }),
      assistant('b2', T + 32 * min, [{ type: 'text', text: '叫年糕？' }], { parent_message_uuid: 'b1' }),
      human('b3old', T + 33 * min, '要两个字的', { parent_message_uuid: 'b2' }),
      assistant('b4old', T + 34 * min, [{ type: 'text', text: '团子' }], { parent_message_uuid: 'b3old' }),
      human('b3', T + 35 * min, '要英文的', { parent_message_uuid: 'b2' }),
      assistant('b4', T + 36 * min, [{ type: 'text', text: 'Mochi' }], { parent_message_uuid: 'b3' }),
    ],
  },
  // 会话 4：坏的（没有 chat_messages）
  { uuid: 'cw-4', name: '坏的', created_at: iso(T) },
  // 会话 5：消息时间坏了（回退到会话时间）；重复的消息 uuid；不认识的 sender
  {
    uuid: 'cw-5',
    name: '',
    created_at: iso(T + 50 * min),
    chat_messages: [
      human('e1', T, '时间坏了的一句', { created_at: 'not-a-date', content: [{ type: 'text', text: '时间坏了的一句' }] }),
      assistant('e2', T + 51 * min, [{ type: 'text', text: '收到' }]),
      assistant('e2', T + 51 * min, [{ type: 'text', text: '收到' }]),
      { uuid: 'e3', sender: 'system', created_at: iso(T + 52 * min), text: '系统' },
    ],
  },
];

const json = JSON.stringify(conversations, null, 1);
fs.mkdirSync(path.join(here, 'unzipped'), { recursive: true });
fs.writeFileSync(path.join(here, 'unzipped', 'conversations.json'), json);
fs.writeFileSync(
  path.join(here, 'data-2026-03-10-12-00-00-batch-0000.zip'),
  makeZip([
    { name: 'users.json', data: JSON.stringify([{ uuid: 'acct-x', full_name: '假名字', email_address: 'nobody@example.invalid', verified_phone_number: '+0000' }]) },
    { name: 'projects.json', data: '[]' },
    { name: 'conversations.json', data: json },
  ])
);
console.log('claudeweb 样例已生成：', here);
