import test from 'node:test';
import assert from 'node:assert';
import { decide, ENTER_SEQ, LEAVE_SEQ, parseKeys } from '../src/cli/keys.js';

test('拆键：回车、方向键、退格、Esc、Ctrl+C、大写 S、鼠标、终端回的底色', () => {
  assert.deepStrictEqual(parseKeys('\r'), ['enter']);
  assert.deepStrictEqual(parseKeys('\r\n'), ['enter']);
  assert.deepStrictEqual(parseKeys('\x1b[C\x1b[D\x1bOC\x1bOD'), ['right', 'left', 'right', 'left']);
  assert.deepStrictEqual(parseKeys('\x1b[5~\x1b[6~'), ['pgup', 'pgdn']);
  assert.deepStrictEqual(parseKeys('S s Q'), ['s', 'space', 's', 'space', 'q']);
  assert.deepStrictEqual(parseKeys('\x7f\x03\x1b'), ['backspace', 'ctrl-c', 'esc']);
  // SGR 鼠标：左键按下算一次点击，松开不算；滚轮
  assert.deepStrictEqual(parseKeys('\x1b[<0;12;5M\x1b[<0;12;5m'), ['click', 'mouse']);
  assert.deepStrictEqual(parseKeys('\x1b[<2;3;3M\x1b[<64;1;1M\x1b[<65;1;1M'), ['mouse', 'wheelup', 'wheeldown']);
  // 底色查询的回答晚到了，也不能被当成按键
  assert.deepStrictEqual(parseKeys('\x1b]11;rgb:1e1e/1e1e/1e1e\x1b\\'), ['osc']);
  assert.deepStrictEqual(parseKeys('\x1b]11;rgb:ffff/ffff/ffff\x07\r'), ['osc', 'enter']);
});

const mid = { page: 3, total: 12, busy: false };
const last = { page: 11, total: 12, busy: false };

test('Enter、空格、→、鼠标左键 = 下一页；← 和退格 = 上一页', () => {
  for (const k of ['enter', 'space', 'right', 'click', 'pgdn']) assert.deepStrictEqual(decide(k, mid), { type: 'page', to: 4 }, k);
  for (const k of ['left', 'backspace', 'pgup']) assert.deepStrictEqual(decide(k, mid), { type: 'page', to: 2 }, k);
  assert.strictEqual(decide('left', { page: 0, total: 12 }).type, 'hint');
});

test('Enter 绝不退出：最后一页 Enter 生成分享图，别的键翻不过去只提示', () => {
  for (let page = 0; page < 12; page++) assert.notStrictEqual(decide('enter', { page, total: 12 }).type, 'quit', 'page ' + page);
  assert.deepStrictEqual(decide('enter', last), { type: 'share' });
  for (const k of ['space', 'right', 'click']) assert.strictEqual(decide(k, last).type, 'hint', k);
});

test('没有 S 换风格（按了只提示怎么用），Q、Esc、Ctrl+C 退出', () => {
  assert.deepStrictEqual(decide('s', mid), { type: 'hint', msg: 'keys' });
  for (const k of ['q', 'esc', 'ctrl-c']) assert.deepStrictEqual(decide(k, mid), { type: 'quit' }, k);
  assert.strictEqual(decide('tab', mid).type, 'hint'); // Tab 不再切东西，只提示怎么用
});

test('动画放着时：按键只跳过动画、不翻页；退出键照样退出；鼠标松开和底色回答不算按键', () => {
  const busy = { ...mid, busy: true };
  for (const k of ['enter', 'space', 'click', 's', 'left']) assert.deepStrictEqual(decide(k, busy), { type: 'skip' }, k);
  assert.deepStrictEqual(decide('q', busy), { type: 'quit' });
  assert.strictEqual(decide('mouse', busy), null);
  assert.strictEqual(decide('osc', busy), null);
});

test('进出控制码：进来开鼠标上报（SGR）、关自动换行；出去全部恢复', () => {
  for (const c of ['\x1b[?1049h', '\x1b[?1000h', '\x1b[?1006h', '\x1b[?25l']) assert.ok(ENTER_SEQ.includes(c), JSON.stringify(c));
  for (const c of ['\x1b[?1000l', '\x1b[?1006l', '\x1b[?7h', '\x1b[?25h', '\x1b[?1049l']) assert.ok(LEAVE_SEQ.includes(c), JSON.stringify(c));
  // 先关鼠标再离开备用屏
  assert.ok(LEAVE_SEQ.indexOf('\x1b[?1000l') < LEAVE_SEQ.indexOf('\x1b[?1049l'));
});
