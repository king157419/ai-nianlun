// 翻页界面的按键：先把终端送来的一串字节拆成一个个键，再决定这个键做什么。两步都是纯函数，方便测。
//
// 一条直线：Enter / 空格 / → / 鼠标左键 = 下一页，← / 退格 = 上一页，Q / Esc 退出。（没有 S：终端只有一张成绩单，别的都是后面的页）
// 最后一页是「分享」页，那里 Enter 生成分享图。Enter 永远不退出。
// 动画放着的时候，按什么键（退出键除外）都只是跳过动画，不翻页。

// 拆键。认得：方向键（CSI 和 SS3 两种写法）、PageUp/PageDown、Home/End、SGR 鼠标、OSC 回答（终端回的底色，丢掉）。
export function parseKeys(s) {
  const out = [];
  const re = /\x1b\[<(\d+);(\d+);(\d+)([Mm])|\x1b\][\s\S]*?(?:\x07|\x1b\\)|\x1b\[([\d;]*)([A-Za-z~])|\x1bO([A-Za-z])|\x1b\[M[\s\S]{3}|\r\n|[\s\S]/gu;
  let m;
  while ((m = re.exec(String(s)))) {
    const a = m[0];
    if (m[1] != null) {
      const btn = +m[1];
      const press = m[4] === 'M';
      if (btn === 64) out.push('wheelup');
      else if (btn === 65) out.push('wheeldown');
      else if (btn === 0 && press) out.push('click');
      else out.push('mouse'); // 松开、右键、中键：不管
      continue;
    }
    if (a.startsWith('\x1b]')) {
      out.push('osc');
      continue;
    }
    if (a.startsWith('\x1b[M')) {
      out.push('mouse');
      continue;
    }
    if (m[6] != null || m[7] != null) {
      const f = m[6] || m[7];
      const p = m[5] || '';
      const k = { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end', Z: 'backtab' }[f];
      if (f === '~') out.push({ 5: 'pgup', 6: 'pgdn', 1: 'home', 7: 'home', 4: 'end', 8: 'end' }[p] || 'other');
      else out.push(k || 'other');
      continue;
    }
    if (a === '\r' || a === '\n' || a === '\r\n') out.push('enter');
    else if (a === ' ') out.push('space');
    else if (a === '\x7f' || a === '\b') out.push('backspace');
    else if (a === '\x03') out.push('ctrl-c');
    else if (a === '\x1b') out.push('esc');
    else if (a === '\t') out.push('tab');
    else if (a < ' ') out.push('other');
    else out.push(a.length === 1 ? a.toLowerCase() : a);
  }
  return out;
}

const NEXT = new Set(['enter', 'space', 'right', 'pgdn', 'click', 'l']);
const PREV = new Set(['left', 'backspace', 'pgup', 'h']);
const QUIT = new Set(['q', 'esc', 'ctrl-c']);
const IGNORE = new Set(['osc', 'mouse']);

// 这个键做什么。ctx: { page 当前第几页（从 0 起）, total 一共几页, busy 动画是否还在放, brief 默认那一屏（nianlun） }
// 默认那一屏只有一页：Enter（空格、→、点一下、W 也行）= 在浏览器里打开网页版看完整版，Q 退出。
// 返回 null（不理）或 { type: 'quit' | 'skip' | 'page' | 'share' | 'scroll' | 'web' | 'hint', ... }
export function decide(key, ctx) {
  if (IGNORE.has(key)) return null;
  if (QUIT.has(key)) return { type: 'quit' };
  if (ctx.busy) return { type: 'skip' }; // 跳过动画的这一下不算翻页
  if (ctx.brief) return NEXT.has(key) || key === 'w' ? { type: 'web' } : { type: 'hint', msg: 'brief' };
  // 猜一猜那一页：1 / 2 / 3 选一个（不选直接 Enter 也能往后翻）
  if (ctx.guess && (key === '1' || key === '2' || key === '3')) return { type: 'guess', pick: +key - 1 };
  if (key === 'p') return { type: 'save' };
  const last = ctx.page >= ctx.total - 1;
  if (NEXT.has(key)) {
    if (!last) return { type: 'page', to: ctx.page + 1 };
    return key === 'enter' ? { type: 'share' } : { type: 'hint', msg: 'last' };
  }
  if (PREV.has(key)) return ctx.page > 0 ? { type: 'page', to: ctx.page - 1 } : { type: 'hint', msg: 'first' };
  if (key === 'w') return { type: 'web' };
  if (key === 'home') return { type: 'page', to: 0 };
  if (key === 'end') return { type: 'page', to: ctx.total - 1 };
  if (key === 'up' || key === 'k') return { type: 'scroll', by: -1 };
  if (key === 'down' || key === 'j') return { type: 'scroll', by: 1 };
  if (key === 'wheelup') return { type: 'scroll', by: -3 };
  if (key === 'wheeldown') return { type: 'scroll', by: 3 };
  return { type: 'hint', msg: 'keys' }; // 按了别的键：底栏提示一下怎么用
}

// 进出翻页界面要发的控制码。退出时一定全部恢复：关鼠标上报、开自动换行、显示光标、回到原来的屏幕。
export const ENTER_SEQ = '\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[?1000h\x1b[?1006h\x1b[2J';
export const LEAVE_SEQ = '\x1b[?1000l\x1b[?1006l\x1b[?7h\x1b[0m\x1b[?25h\x1b[?1049l';
