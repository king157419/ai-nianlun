// 生成 Cursor 样例库（全部人工编造）。用法：node test/fixtures/cursor/make.mjs
// 产物：test/fixtures/cursor/Cursor/User/{globalStorage,workspaceStorage}/…，结构照 Cursor 的公开资料。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';


// node --test 会把 test/ 下所有 .mjs 都当测试跑；生成脚本只在手动运行时干活，免得测试途中改写样例
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const here = path.dirname(fileURLToPath(import.meta.url));
const user = path.join(here, 'Cursor', 'User');

function freshDB(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(file + ext, { force: true });
  const db = new DatabaseSync(file);
  // 两张表的结构照 VS Code / Cursor：key 唯一，value 是 BLOB（多数时候存的是 JSON 文本）
  db.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
  db.exec('CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
  return db;
}

function put(db, table, key, value) {
  const v = typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value);
  db.prepare(`INSERT INTO ${table} (key, value) VALUES (?, ?)`).run(key, v);
}

const T = Date.UTC(2026, 2, 10, 2, 0, 0); // 2026-03-10 10:00 北京时间
const min = 60000;
const iso = (t) => new Date(t).toISOString();

// ---------- 全局库 ----------
const g = freshDB(path.join(user, 'globalStorage', 'state.vscdb'));

// 对话 A：项目 proj-alpha（靠工作区库映射），两轮；时间戳混用字符串、数字、timingInfo
put(g, 'cursorDiskKV', 'composerData:comp-a', {
  _v: 14,
  composerId: 'comp-a',
  name: '修登录页',
  createdAt: T,
  lastUpdatedAt: T + 30 * min,
  status: 'completed',
  modelConfig: { modelName: 'claude-4.5-sonnet', maxMode: false },
  fullConversationHeadersOnly: [
    { bubbleId: 'a-u1', type: 1 },
    { bubbleId: 'a-a1', type: 2 },
    { bubbleId: 'a-a1b', type: 2 },
    { bubbleId: 'a-a1c', type: 2 },
    { bubbleId: 'a-u2', type: 1 },
    { bubbleId: 'a-a2', type: 2 },
  ],
  subComposerIds: ['comp-d'],
  totalLinesAdded: 12,
  totalLinesRemoved: 3,
});
put(g, 'cursorDiskKV', 'bubbleId:comp-a:a-u1', { _v: 3, bubbleId: 'a-u1', type: 1, text: '登录按钮点了没反应，帮我看看', createdAt: iso(T + 1 * min), requestId: 'req-1' });
put(g, 'cursorDiskKV', 'bubbleId:comp-a:a-a1', { _v: 3, bubbleId: 'a-a1', type: 2, text: '先跑一下测试。', createdAt: T + 2 * min, modelInfo: { modelName: 'claude-4.5-sonnet' }, tokenCount: { inputTokens: 0, outputTokens: 0 } });
put(g, 'cursorDiskKV', 'bubbleId:comp-a:a-a1b', { _v: 3, bubbleId: 'a-a1b', type: 2, text: '', createdAt: iso(T + 3 * min), toolFormerData: { name: 'run_terminal_cmd', params: JSON.stringify({ command: 'npm test -- login' }), status: 'completed' } });
put(g, 'cursorDiskKV', 'bubbleId:comp-a:a-a1c', { _v: 3, bubbleId: 'a-a1c', type: 2, text: '问题在事件绑定，已改好。', createdAt: iso(T + 4 * min) });
// 用户气泡没有 createdAt，只有 timingInfo（兜底取法）
put(g, 'cursorDiskKV', 'bubbleId:comp-a:a-u2', { _v: 3, bubbleId: 'a-u2', type: 1, text: '再加个记住我', timingInfo: { clientStartTime: T + 10 * min } });
put(g, 'cursorDiskKV', 'bubbleId:comp-a:a-a2', { _v: 3, bubbleId: 'a-a2', type: 2, text: '加好了。', createdAt: iso(T + 11 * min), modelInfo: { modelName: 'claude-4.5-sonnet' }, tokenCount: { inputTokens: 1200, outputTokens: 300 } });

// 对话 B：没进工作区映射，靠 workspaceIdentifier；模型 default（自动）；值存成 BLOB
put(g, 'cursorDiskKV', 'composerData:comp-b', Buffer.from(JSON.stringify({
  _v: 11,
  composerId: 'comp-b',
  name: '',
  createdAt: T + 60 * min,
  modelConfig: { modelName: 'default' },
  workspaceIdentifier: { id: 'w1', uri: { fsPath: '/home/demo/beta', path: '/home/demo/beta', scheme: 'file' } },
})));
put(g, 'cursorDiskKV', 'bubbleId:comp-b:b-u1', Buffer.from(JSON.stringify({ type: 1, text: '把 README 改成中文', createdAt: iso(T + 61 * min) })));
put(g, 'cursorDiskKV', 'bubbleId:comp-b:b-a1', { type: 2, text: '好的。', createdAt: iso(T + 62 * min), modelInfo: { modelName: 'default' } });
put(g, 'cursorDiskKV', 'bubbleId:comp-b:b-a2', { type: 2, text: '', createdAt: iso(T + 63 * min), toolFormerData: { name: 'edit_file', rawArgs: JSON.stringify({ target_file: 'README.md', instructions: '翻译' }) } });

// 对话 C：老格式，气泡内嵌在 conversation 数组里，没有逐条时间；其中一条又有独立行（重复）
put(g, 'cursorDiskKV', 'composerData:comp-c', {
  _v: 3,
  composerId: 'comp-c',
  name: '老对话',
  createdAt: T + 120 * min,
  conversation: [
    { bubbleId: 'c-u1', type: 1, text: '这个正则什么意思' },
    { bubbleId: 'c-a1', type: 2, text: '匹配邮箱。' },
  ],
});
put(g, 'cursorDiskKV', 'bubbleId:comp-c:c-u1', { bubbleId: 'c-u1', type: 1, text: '这个正则什么意思', createdAt: iso(T + 120 * min) });

// 对话 D：子对话（A 派出去的），不算人说的话
put(g, 'cursorDiskKV', 'composerData:comp-d', { composerId: 'comp-d', createdAt: T + 5 * min, subagentInfo: { parentRequestId: 'req-1' } });
put(g, 'cursorDiskKV', 'bubbleId:comp-d:d-u1', { type: 1, text: '（主代理给子代理的任务说明）', createdAt: iso(T + 5 * min) });
put(g, 'cursorDiskKV', 'bubbleId:comp-d:d-a1', { type: 2, text: '查完了', createdAt: iso(T + 6 * min), modelInfo: { modelName: 'gpt-5' } });

// 对话 E：没有 composerData 的孤儿气泡
put(g, 'cursorDiskKV', 'bubbleId:comp-e:e-u1', { type: 1, text: '孤儿对话的提问', createdAt: iso(T + 200 * min) });
put(g, 'cursorDiskKV', 'bubbleId:comp-e:e-a1', { type: 2, text: '孤儿对话的回答', createdAt: iso(T + 201 * min) });

// 坏记录：JSON 坏了、工具子行（composerId 段带换行）、不认识的气泡类型、空值
put(g, 'cursorDiskKV', 'bubbleId:comp-e:e-bad', '{"type":1,"text":"半截');
put(g, 'cursorDiskKV', 'bubbleId:task-call_x\nfc_y:z1', { type: 2, text: '工具子行，不该算', createdAt: iso(T) });
put(g, 'cursorDiskKV', 'bubbleId:comp-e:e-odd', { type: 7, text: '未知类型', createdAt: iso(T) });
put(g, 'cursorDiskKV', 'composerData:comp-broken', 'not json');
// 不相干的键：范围查询不该碰到
put(g, 'cursorDiskKV', 'checkpointId:comp-a:x', { files: [] });
put(g, 'cursorDiskKV', 'agentKv:blob:abc', '{"role":"user","content":"不读"}');
put(g, 'ItemTable', 'composer.composerHeaders', { allComposers: [] });
g.close();

// ---------- 工作区库 ----------
function workspace(hash, wsJson, items) {
  const dir = path.join(user, 'workspaceStorage', hash);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'workspace.json'), JSON.stringify(wsJson));
  if (!items) {
    fs.rmSync(path.join(dir, 'state.vscdb'), { force: true });
    return;
  }
  const db = freshDB(path.join(dir, 'state.vscdb'));
  for (const [k, v] of Object.entries(items)) put(db, 'ItemTable', k, v);
  db.close();
}

workspace('ws1alpha', { folder: 'file:///c%3A/Users/demo/proj-alpha' }, {
  'composer.composerData': { allComposers: [{ composerId: 'comp-a', name: '修登录页' }], selectedComposerIds: ['comp-a'] },
});
workspace('ws2old', { folder: 'file:///home/demo/old-proj' }, {
  'composer.composerHeaders': { allComposers: [{ composerId: 'comp-c' }] },
  // 很老版本的 Chat 面板（键名和结构是猜的，见读取器注释）
  'workbench.panel.aichat.view.aichat.chatdata': {
    tabs: [
      {
        tabId: 'tab1',
        chatTitle: '面板里的老聊天',
        lastSendTime: T + 300 * min,
        bubbles: [
          { id: 'l-u1', type: 'user', text: '怎么写单元测试' },
          { id: 'l-a1', type: 'ai', text: '用 node:test。', modelType: 'gpt-4' },
          { id: 'l-u2', type: 'user', text: '再举个例子' },
          { id: 'l-a2', type: 'ai', text: '例子如下……' },
        ],
      },
      { tabId: 'tab-empty', bubbles: [] },
    ],
  },
});
workspace('ws3nodb', { folder: 'file:///home/demo/no-db' }, null);

console.log('cursor 样例已生成：', user);
