// 开发用：不开真终端，把命令行版每一页「拍」下来（每页存一份格子 JSON），再用 term-png.py 以真实字体画成 PNG。
// 用法：node tools/term-shot.mjs <输出目录> [宽x高=100x34] [按键序列] [其余参数原样传给 nianlun]
//   按键序列：逗号隔开，如 enter,s,click,left,q；- 表示不按键；不写就一路按「→」翻到最后一页（不按 Enter，免得在最后一页写出分享图）
// 例子：node tools/term-shot.mjs 输出 80x30 - --demo           （成绩单进场后那一屏）
//       node tools/term-shot.mjs 输出 80x30 '' story --demo     （从第一张卡片翻到分享页）
//       SHOT_BG=#fafafa SHOT_FG=#333333 node tools/term-shot.mjs ...   （浅色终端）
// 它假装自己是一个真彩终端（会回答 OSC 11 背景色查询，SHOT_NO_OSC=1 则不回答），记下程序输出的全部控制码，
// 用一个小终端模拟器（备用屏、自动换行、滚屏、光标移动）还原成一格一格的画面。画面怎么画字由 term-png.py 决定。
import fs from 'node:fs';
import path from 'node:path';

const [outDir, size = '100x34', keys = '', ...rest] = process.argv.slice(2);
const [COLS, ROWS] = size.split('x').map(Number);
const BG = process.env.SHOT_BG || '#1e1f24';
const FG = process.env.SHOT_FG || '#d6d3cc';
fs.mkdirSync(outDir, { recursive: true });

let buf = '';
const realExit = process.exit;
const realWrite = process.stderr.write.bind(process.stderr);
Object.defineProperty(process.stdout, 'isTTY', { value: true });
Object.defineProperty(process.stdout, 'columns', { value: COLS });
Object.defineProperty(process.stdout, 'rows', { value: ROWS });
process.stdout.getColorDepth = () => +process.env.SHOT_DEPTH || 24;
const hex4 = (h) => h.replace('#', '').match(/../g).map((x) => x + x).join('/');
process.stdout.write = (s) => {
  s = String(s);
  buf += s;
  if (!process.env.SHOT_NO_OSC && s.includes('\x1b]11;?')) setTimeout(() => process.stdin.emit('data', '\x1b]11;rgb:' + hex4(BG) + '\x1b\\'), 5);
  return true;
};
// SHOT_LOAD=1：读取阶段（写在标准错误上）也当成终端，一起记下来，好拍读取动画
if (process.env.SHOT_LOAD) {
  Object.defineProperty(process.stderr, 'isTTY', { value: true });
  process.stderr.getColorDepth = () => 24;
  process.stderr.write = (s) => {
    buf += String(s);
    return true;
  };
}
Object.defineProperty(process.stdin, 'isTTY', { value: true });
process.stdin.setRawMode = () => process.stdin;
process.stdin.resume = () => process.stdin;
process.stdin.pause = () => process.stdin;
process.stdin.setEncoding = () => process.stdin;
process.env.TERM_PROGRAM = 'claude-desktop';
process.env.COLORTERM = 'truecolor';
if (process.env.SHOT_SAFE) {
  delete process.env.WT_SESSION;
  delete process.env.TERM_PROGRAM;
  delete process.env.TERM;
  process.env.NIANLUN_SAFE = '1';
}

function wide(cp) {
  return (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0x303e) || (cp >= 0x3041 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff);
}

const blankGrid = () => Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
function emulate(s) {
  let main = blankGrid();
  let alt = null;
  let grid = main;
  let y = 0;
  let x = 0;
  let pending = false; // 写到最后一列后「待换行」
  let wrap = true;
  let saved = null;
  let st = {};
  const scroll = () => {
    grid.shift();
    grid.push(new Array(COLS).fill(null));
  };
  const newline = () => {
    if (y === ROWS - 1) scroll();
    else y++;
  };
  const re = /\x1b\][\s\S]*?(?:\x07|\x1b\\)|\x1b\[([?<>=]?)([\d;]*)([ -\/]*)([@-~])|\x1b[78]|\x1b.|([\s\S])/gu;
  let m;
  while ((m = re.exec(s))) {
    const all = m[0];
    if (all.startsWith('\x1b]')) continue;
    if (all === '\x1b7') {
      saved = { x, y };
      continue;
    }
    if (all === '\x1b8') {
      if (saved) ({ x, y } = saved);
      continue;
    }
    if (m[4]) {
      const priv = m[1];
      const a = m[2].split(';').map((v) => parseInt(v, 10) || 0);
      const f = m[4];
      if (priv === '?') {
        const on = f === 'h';
        for (const p of a) {
          if (p === 7) wrap = on;
          if (p === 1049 || p === 47 || p === 1047) {
            if (on && !alt) {
              saved = { x, y };
              alt = blankGrid();
              grid = alt;
            } else if (!on && alt) {
              alt = null;
              grid = main;
              if (saved) ({ x, y } = saved);
            }
          }
        }
        continue;
      }
      if (priv) continue;
      pending = false;
      if (f === 'H' || f === 'f') {
        y = Math.min(ROWS - 1, Math.max(0, (a[0] || 1) - 1));
        x = Math.min(COLS - 1, Math.max(0, (a[1] || 1) - 1));
      } else if (f === 'G') x = Math.min(COLS - 1, Math.max(0, (a[0] || 1) - 1));
      else if (f === 'K') {
        const from = a[0] === 2 || a[0] === 1 ? 0 : x;
        const to = a[0] === 1 ? x + 1 : COLS;
        for (let i = from; i < to; i++) grid[y][i] = null;
      } else if (f === 'J') {
        if (a[0] === 2 || a[0] === 3) for (const r of grid) r.fill(null);
        else for (let yy = y; yy < ROWS; yy++) for (let i = yy === y ? x : 0; i < COLS; i++) grid[yy][i] = null;
      } else if (f === 'F' || f === 'A') {
        y = Math.max(0, y - (a[0] || 1));
        if (f === 'F') x = 0;
      } else if (f === 'E' || f === 'B') {
        y = Math.min(ROWS - 1, y + (a[0] || 1));
        if (f === 'E') x = 0;
      } else if (f === 'C') x = Math.min(COLS - 1, x + (a[0] || 1));
      else if (f === 'D') x = Math.max(0, x - (a[0] || 1));
      else if (f === 'm') {
        if (!m[2]) a[0] = 0;
        for (let i = 0; i < a.length; i++) {
          const c = a[i];
          if (c === 0) st = {};
          else if (c === 1) st = { ...st, bold: true };
          else if (c === 2) st = { ...st, dim: true };
          else if (c === 22) st = { ...st, bold: false, dim: false };
          else if (c === 7) st = { ...st, inv: true };
          else if (c === 27) st = { ...st, inv: false };
          else if (c === 4) st = { ...st, u: true };
          else if (c === 24) st = { ...st, u: false };
          else if (c === 39) st = { ...st, fg: null };
          else if (c === 49) st = { ...st, bg: null };
          else if ((c === 38 || c === 48) && a[i + 1] === 2) {
            st = { ...st, [c === 38 ? 'fg' : 'bg']: `rgb(${a[i + 2]},${a[i + 3]},${a[i + 4]})` };
            i += 4;
          } else if ((c === 38 || c === 48) && a[i + 1] === 5) {
            const n = a[i + 2];
            let col;
            if (n >= 232) col = `rgb(${8 + (n - 232) * 10},${8 + (n - 232) * 10},${8 + (n - 232) * 10})`;
            else {
              const k = n - 16;
              const v = (q) => (q ? 55 + q * 40 : 0);
              col = `rgb(${v(Math.floor(k / 36))},${v(Math.floor(k / 6) % 6)},${v(k % 6)})`;
            }
            st = { ...st, [c === 38 ? 'fg' : 'bg']: col };
            i += 2;
          }
        }
      }
      continue;
    }
    if (all.length === 2 && all[0] === '\x1b') continue;
    const ch = m[5];
    if (ch === '\r') {
      x = 0;
      pending = false;
    } else if (ch === '\n') {
      newline();
      x = 0; // 终端里程序都开着 ONLCR，\n 等于回车换行
      pending = false;
    } else if (ch === '\b') x = Math.max(0, x - 1);
    else if (ch === '\x1b' || ch < ' ') continue;
    else {
      const w = wide(ch.codePointAt(0)) ? 2 : 1;
      if (pending || x + w > COLS) {
        if (wrap) {
          newline();
          x = 0;
        } else x = COLS - w;
        pending = false;
      }
      grid[y][x] = { ch, w, ...st };
      if (w === 2) grid[y][x + 1] = { ch: '', w: 0, ...st };
      x += w;
      if (x >= COLS) {
        x = COLS - 1;
        pending = true;
      }
    }
  }
  return grid;
}

const lastLine = (grid) => grid[ROWS - 1].map((c) => (c ? c.ch : ' ')).join('');
let n = 0;
let last = null;
const snap = () => {
  last = emulate(buf);
  fs.writeFileSync(path.join(outDir, String(++n).padStart(2, '0') + '.json'), JSON.stringify({ cols: COLS, rows: ROWS, bg: BG, fg: FG, grid: last }));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let exitCode = null;
process.exit = (c) => {
  exitCode = c || 0;
};

const { main } = await import('../src/cli/main.js');
const { CARD_MS } = await import('../src/cli/viewer.js');
let finished = false;
main(rest).then(() => (finished = true));
// SHOT_FRAMES=毫秒：进场动画期间每隔这么久拍一帧，用来确认画面确实是一点点出来的
const every = +process.env.SHOT_FRAMES || 0;
const t0 = Date.now();
// 默认等成绩单的进场动画（数字从 0 滚到最终值）放完再拍：以前只等 2.3 秒，动画要 2.8 秒，
// 拍到的数字还差一点没滚到头（2,091 / 2,092 这种），几张图之间对不上
const settle = +process.env.SHOT_WAIT || CARD_MS + 600;
let lastFrame = 0;
while (!finished && Date.now() - t0 < settle) {
  if (every && Date.now() - lastFrame >= every) {
    lastFrame = Date.now();
    snap();
  }
  await sleep(every ? Math.min(every, 50) : 100);
}
if (finished && !buf.includes('\x1b[?1049h')) {
  // 不等按键的输出（重定向、--plain、窗口太小）：整段输出拍一张
  snap();
  realWrite('拍了 ' + n + ' 张，存到 ' + outDir + '\n');
  realExit(0);
}
const map = { right: '\x1b[C', left: '\x1b[D', up: '\x1b[A', down: '\x1b[B', enter: '\r', tab: '\t', esc: '\x1b', space: ' ', bs: '\x7f', click: '\x1b[<0;20;10M\x1b[<0;20;10m', wheeldown: '\x1b[<65;20;10M', wheelup: '\x1b[<64;20;10M' };
const auto = !keys;
const seq = keys === '-' ? [] : keys ? keys.split(',') : new Array(40).fill('right');
const turn = +process.env.SHOT_TURN || 900;
for (const k of seq) {
  if (finished || exitCode != null) break;
  snap();
  const pg = lastLine(last).match(/(\d+)\/(\d+)\s*$/);
  if (auto && pg && pg[1] === pg[2]) break; // 到最后一页了
  process.stdin.emit('data', map[k] || k);
  await sleep(turn);
}
if (!finished && exitCode == null) {
  snap();
  process.stdin.emit('data', 'q');
  await sleep(300);
}
if (process.env.SHOT_AFTER) snap(); // 退出后的样子（留在终端里的那一屏）
const tail = buf.slice(buf.lastIndexOf('\x1b[?1049h'));
realWrite('拍了 ' + n + ' 张，存到 ' + outDir + '；退出码 ' + exitCode + '；恢复终端 ' + (tail.includes('\x1b[?1000l\x1b[?1006l\x1b[?7h\x1b[0m\x1b[?25h\x1b[?1049l') ? '有' : '无') + '\n');
realExit(0);
