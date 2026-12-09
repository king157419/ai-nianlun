// 生成 Antigravity 读取器的样例数据（全部人工编造）。用法：node test/fixtures/antigravity/make.mjs
// 产出 test/fixtures/antigravity/home/.gemini/{antigravity,antigravity-cli}/…
// 覆盖的情况：
//   A 图形版正常会话（库）：人输入 2 条（一条只有分段字段）、回复 2 次（不同模型）、失败调用 1 次、
//     CHECKPOINT 带用量（不算）、工具结果步骤（不算）、改文件/写文件/跑命令；另有一份被截断的转录（应被忽略）
//   B 图形版子代理会话（库）：父会话 = A，里面的人输入不算
//   C 只有转录、没有库：坏行、空行、系统注入、CHECKPOINT
//   D 旧版加密 .pb：只记一个会话
//   E 只在摘要里出现的会话；F 摘要 step_count=0（跳过）；G 摘要时间是 0001 年（跳过）
//   H 命令行无界面调用（输入对不上交互历史）→ 当派生会话
//   I 命令行交互会话（输入时间在 history.jsonl 里）
//   J 命令行空壳库 + 转录（库读不出东西，退回转录）
//   摘要去重：H 同时出现在两个摘要库里
if (process.env.NODE_TEST_CONTEXT) process.exit(0); // 被测试运行器误当成测试时什么都不做
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const here = path.dirname(fileURLToPath(import.meta.url));
const home = path.join(here, 'home');
const gui = path.join(home, '.gemini', 'antigravity');
const cli = path.join(home, '.gemini', 'antigravity-cli');
fs.rmSync(home, { recursive: true, force: true });

// ---- 极简 protobuf 编码 ----
function varint(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
}
// fields: [[字段号, 值], …]；值是数字 → varint，字符串/Buffer → 长度前缀，数组 → 嵌套消息
function pb(fields) {
  const parts = [];
  for (const [f, v] of fields) {
    if (typeof v === 'number') parts.push(varint(f * 8), varint(v));
    else {
      const b = Array.isArray(v) ? pb(v) : Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8');
      parts.push(varint(f * 8 + 2), varint(b.length), b);
    }
  }
  return Buffer.concat(parts);
}
const ts = (iso) => {
  const ms = Date.parse(iso);
  return [
    [1, Math.floor(ms / 1000)],
    [2, (ms % 1000) * 1e6],
  ];
};
const usage = (inp, out, cr, rid) => [[1, 1427], [2, inp], [3, out], ...(cr ? [[5, cr]] : []), [9, 7], [10, 3], ...(rid ? [[11, rid]] : [])];

function makeDb(file, { blob, gens = [], steps = [], empty = false }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('create table trajectory_meta (trajectory_id text, cascade_id text, trajectory_type integer, source integer, primary key (trajectory_id))');
  db.exec('create table steps (idx integer, step_type integer not null default 0, status integer not null default 0, has_subtrajectory numeric not null default false, metadata blob, error_details blob, permissions blob, task_details blob, render_info blob, step_payload blob, step_format integer not null default 0, primary key (idx))');
  db.exec('create table gen_metadata (idx integer, data blob, size integer not null default 0, primary key (idx))');
  db.exec('create table trajectory_metadata_blob (id text default "main", data blob, primary key (id))');
  if (!empty) {
    if (blob) db.prepare('insert into trajectory_metadata_blob values (?, ?)').run('main', pb(blob));
    gens.forEach((g, i) => db.prepare('insert into gen_metadata (idx, data) values (?, ?)').run(i, pb([[1, g]])));
    steps.forEach((s, i) => db.prepare('insert into steps (idx, step_type, status, metadata, step_payload) values (?, ?, ?, ?, ?)').run(i, s.type, s.status || 3, pb(s.md), pb(s.payload || [])));
  }
  db.close();
}

const genRow = (display, internal, use) => [[4, use], [19, internal], [20, [[1, 'trajectory_id'], [2, 'x']]], [21, display]];

// ---- A：图形版正常会话 ----
const A = 'aaaaaaaa-0000-4000-8000-000000000001';
makeDb(path.join(gui, 'conversations', A + '.db'), {
  blob: [[1, [[1, 'file:///d%3A/work/demo']]], [2, ts('2026-03-10T08:00:00Z')], [6, A], [7, 'file:///d%3A/work/demo'], [18, 'outside-of-project']],
  gens: [
    genRow('Gemini 4 Neon (XHigh)', 'gemini-4-neon', usage(1000, 200, 5000, 'resp-1')),
    genRow('Gemini 4 Neon (XHigh)', '', []), // 失败的调用：全 0、没有响应 ID
    genRow('Claude Opus 5.5 (High)', 'claude-opus-5-5-high', usage(300, 50, 0, 'resp-2')),
  ],
  steps: [
    { type: 14, md: [[1, ts('2026-03-10T08:00:01Z')]], payload: [[1, 14], [19, [[2, '帮我改一下标题'], [4, '']]]] },
    {
      type: 15,
      md: [[1, ts('2026-03-10T08:00:05Z')], [9, usage(1000, 200, 5000, 'resp-1')]],
      payload: [
        [1, 15],
        [20, [
          [1, '好的，已经改了。'],
          [3, '（思考内容不计入字数）'],
          [7, [[1, 'call_1'], [2, 'edit_file'], [3, JSON.stringify({ Path: 'D:/work/demo/a.md', Target: 'old', Replacement: 'new\nline' })]]],
          [7, [[1, 'call_2'], [2, 'run_command'], [3, JSON.stringify({ CommandLine: 'npm test', WaitMsBeforeAsync: 0 })]]],
        ]],
      ],
    },
    { type: 132, md: [[1, ts('2026-03-10T08:00:06Z')]], payload: [[1, 132]] }, // 工具结果，不算
    { type: 15, status: 6, md: [[1, ts('2026-03-10T08:00:07Z')]], payload: [[1, 15], [20, [[12, 2]]]] }, // 失败：没用量没正文
    { type: 23, md: [[1, ts('2026-03-10T08:00:08Z')], [9, usage(99999, 9999, 0, 'resp-ck')]] }, // CHECKPOINT 的用量不算
    { type: 14, md: [[1, ts('2026-03-10T08:01:00Z')]], payload: [[1, 14], [19, [[3, [[1, '再写个文件']]], [4, '']]]] }, // 只有分段字段
    {
      type: 15,
      md: [[1, ts('2026-03-10T08:01:10Z')], [9, usage(300, 50, 0, 'resp-2')]],
      payload: [[1, 15], [20, [[7, [[1, 'call_3'], [2, 'write_file'], [3, JSON.stringify({ Path: 'D:/work/demo/b.py', Content: 'a\nb\nc' })]]]]]],
    },
  ],
});
// A 的截断转录：库读得出就不该再用它
const aLog = path.join(gui, 'brain', A, '.system_generated', 'logs');
fs.mkdirSync(aLog, { recursive: true });
fs.writeFileSync(path.join(aLog, 'transcript_full.jsonl'), JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-03-10T08:00:05Z', model: 'gemini-4-neon-xhigh', input_tokens: 1, output_tokens: 1, cache_read_tokens: 0 }) + '\n');

// ---- B：子代理会话 ----
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
makeDb(path.join(gui, 'conversations', B + '.db'), {
  blob: [[2, ts('2026-03-10T08:02:00Z')], [4, [[1, 'research']]], [5, A], [6, A], [7, 'file:///d%3A/work/demo']],
  gens: [genRow('Gemini 4 Carbon (High)', 'gemini-4-carbon', usage(400, 40, 4000, 'resp-b1'))],
  steps: [
    { type: 14, md: [[1, ts('2026-03-10T08:02:01Z')]], payload: [[1, 14], [19, [[2, '父会话派来的任务']]]] },
    { type: 15, md: [[1, ts('2026-03-10T08:02:30Z')], [9, usage(400, 40, 4000, 'resp-b1')]], payload: [[1, 15], [20, [[1, '查完了'], [7, [[1, 'c'], [2, 'search_web'], [3, '{"query":"x"}']]]]]] },
  ],
});

// ---- C：只有转录 ----
const C = 'cccccccc-0000-4000-8000-000000000003';
const cLog = path.join(gui, 'brain', C, '.system_generated', 'logs');
fs.mkdirSync(cLog, { recursive: true });
fs.writeFileSync(
  path.join(cLog, 'transcript_full.jsonl'),
  [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-03-11T09:00:00Z', content: '<USER_REQUEST>\n画一张图\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\n系统注入\n</ADDITIONAL_METADATA>' },
    { step_index: 1, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', created_at: '2026-03-11T09:00:01Z', content: 'task_notification' },
    { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-03-11T09:00:05Z', model: 'gemini-4-hydrogen-tiered-high', input_tokens: 700, cache_read_tokens: 100, output_tokens: 70, content: '画好了', tool_calls: [{ name: 'generate_image', args: { Prompt: 'x' } }] },
    { step_index: 3, source: 'SYSTEM', type: 'CHECKPOINT', status: 'DONE', created_at: '2026-03-11T09:00:06Z', input_tokens: 5000, output_tokens: 500 },
  ]
    .map((o) => JSON.stringify(o))
    .join('\n') + '\n\n{坏行\n'
);

// ---- D：旧版加密 .pb ----
const D = 'dddddddd-0000-4000-8000-000000000004';
fs.writeFileSync(path.join(gui, 'conversations', D + '.pb'), Buffer.from([0x9f, 0x13, 0xe2, 0x07, 0x55, 0xaa, 0x01, 0xfe]));
const dTime = new Date('2026-03-12T10:00:00Z');
fs.utimesSync(path.join(gui, 'conversations', D + '.pb'), dTime, dTime);

// ---- 摘要库 ----
const E = 'eeeeeeee-0000-4000-8000-000000000005';
const F = 'ffffffff-0000-4000-8000-000000000006';
const G = '99999999-0000-4000-8000-000000000007';
const H = '88888888-0000-4000-8000-000000000008';
const I = '77777777-0000-4000-8000-000000000009';
const J = '66666666-0000-4000-8000-000000000010';
function makeSummary(file, rows) {
  const db = new DatabaseSync(file);
  db.exec('create table conversation_summaries (conversation_id text primary key, title text, preview text, step_count integer, last_modified_time datetime, workspace_uris text, status text, source text, project_id text, agent_name text, parent_conversation_id text, nesting_depth integer, last_user_input_time datetime, app_data_dir text, raw_summary blob)');
  const st = db.prepare('insert into conversation_summaries (conversation_id, title, preview, step_count, last_modified_time, workspace_uris, agent_name, parent_conversation_id, nesting_depth, app_data_dir) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const r of rows) st.run(r.id, r.title || '', '预览', r.n ?? 2, r.lm || '2026-03-10 08:05:00.1234567+00:00', JSON.stringify(r.ws || []), r.agent || '', r.parent || '', r.depth || 0, r.app || 'antigravity');
  db.close();
}
fs.mkdirSync(cli, { recursive: true });
makeSummary(path.join(gui, 'conversation_summaries.db'), [
  { id: A, title: '改标题', ws: ['file:///d%3A/work/demo'] },
  { id: B, agent: 'research', parent: A, depth: 1 },
  { id: E, n: 5, lm: '2026-02-01 07:30:00.5+00:00', ws: ['file:///c%3A/old/project'] },
  { id: F, n: 0, lm: '2026-02-02 07:30:00+00:00' },
  { id: G, n: 3, lm: '0001-01-01 00:00:00+00:00' },
  { id: H, n: 4, app: 'antigravity-cli' }, // 图形版摘要里重复收录的命令行会话
]);
makeSummary(path.join(cli, 'conversation_summaries.db'), [
  { id: H, n: 4, app: 'antigravity-cli' },
  { id: I, n: 2, app: 'antigravity-cli' },
]);

// ---- 命令行 ----
const cliBlob = (id) => [[2, ts('2026-03-13T00:00:00Z')], [6, id], [7, 'file:///C:/Users/someone'], [18, 'default-cli-project']];
makeDb(path.join(cli, 'conversations', H + '.db'), {
  blob: cliBlob(H),
  gens: [genRow('Gemini 4 Carbon (High)', 'gemini-4-carbon', usage(800, 80, 0, 'resp-h1'))],
  steps: [
    { type: 14, md: [[1, ts('2026-03-13T01:00:00Z')]], payload: [[1, 14], [19, [[2, '脚本派来的长提示词']]]] },
    { type: 15, md: [[1, ts('2026-03-13T01:00:20Z')], [9, usage(800, 80, 0, 'resp-h1')]], payload: [[1, 15], [20, [[1, '结果']]]] },
  ],
});
makeDb(path.join(cli, 'conversations', I + '.db'), {
  blob: cliBlob(I),
  gens: [genRow('Gemini 3.8 Flash (High)', 'gemini-3.8-flash-n', usage(60, 6, 0, 'resp-i1'))],
  steps: [
    { type: 14, md: [[1, ts('2026-03-13T02:00:03Z')]], payload: [[1, 14], [19, [[2, '你好']]]] },
    { type: 15, md: [[1, ts('2026-03-13T02:00:05Z')], [9, usage(60, 6, 0, 'resp-i1')]], payload: [[1, 15], [20, [[1, '你好！']]]] },
  ],
});
makeDb(path.join(cli, 'conversations', J + '.db'), { empty: true });
const jLog = path.join(cli, 'brain', J, '.system_generated', 'logs');
fs.mkdirSync(jLog, { recursive: true });
fs.writeFileSync(
  path.join(jLog, 'transcript_full.jsonl'),
  [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-03-14T03:00:00Z', content: '<USER_REQUEST>\n交互里说的话\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-03-14T03:00:09Z', model: 'claude-opus-5-5-high', input_tokens: 10, cache_read_tokens: 0, output_tokens: 5, content: '收到' },
  ]
    .map((o) => JSON.stringify(o))
    .join('\n') + '\n'
);
fs.writeFileSync(
  path.join(cli, 'history.jsonl'),
  [
    { display: '/model', timestamp: Date.parse('2026-03-13T01:59:50Z'), workspace: 'C:\\Users\\someone' },
    { display: '你好', timestamp: Date.parse('2026-03-13T02:00:02Z'), workspace: 'C:\\Users\\someone' },
    { display: '交互里说的话', timestamp: Date.parse('2026-03-14T03:00:00Z'), workspace: 'C:\\Users\\someone' },
  ]
    .map((o) => JSON.stringify(o))
    .join('\n') + '\n'
);
console.log('样例已生成：', home);
