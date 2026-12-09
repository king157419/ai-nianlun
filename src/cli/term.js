// 终端里的基本功：算字宽、按标点折行、上颜色。不依赖任何第三方库。

// 一个字符在终端里占几格（中文、全角标点占两格）
export function charWidth(cp) {
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2;
  return 1;
}

export function strWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += charWidth(ch.codePointAt(0));
  return w;
}

export function padEnd(s, w) {
  const d = w - strWidth(s);
  return d > 0 ? s + ' '.repeat(d) : s;
}

export function padStart(s, w) {
  const d = w - strWidth(s);
  return d > 0 ? ' '.repeat(d) + s : s;
}

// 太长就截掉，末尾留省略号
export function clipWidth(s, w) {
  if (strWidth(s) <= w) return s;
  let out = '';
  let n = 0;
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0));
    if (n + cw > w - 2) break;
    out += ch;
    n += cw;
  }
  return out + '..';
}

const CLOSERS = '，。、；：？！」』）》…,.;:?!)%';
const OPENERS = '「『（《(';
const STOPS = '，。、；：？！';

// 把一行带样式的片段折成几行。尽量在标点后面换行，不把英文单词和数字劈开，标点不落在行首。
// segs: [{ t, ...样式 }]，返回 [[seg, …], …]
export function wrapSegs(segs, max) {
  const atoms = [];
  for (const s of segs) {
    const { t, ...style } = s;
    for (const m of String(t).match(/[A-Za-z0-9_.,:%/\\~+#@-]+|\s+|[\s\S]/gu) || []) {
      atoms.push({ t: m, w: strWidth(m), style, sp: /^\s+$/.test(m) });
    }
  }
  // 每个原子所在的小句还剩多宽（到下一个标点为止）
  const rest = new Array(atoms.length).fill(0);
  let acc = 0;
  for (let i = atoms.length - 1; i >= 0; i--) {
    if (STOPS.includes(atoms[i].t) && !(i + 1 < atoms.length && CLOSERS.includes(atoms[i + 1].t))) acc = 0;
    acc += atoms[i].w;
    rest[i] = acc;
  }
  const lines = [];
  let cur = [];
  let w = 0;
  const flush = () => {
    while (cur.length && cur[cur.length - 1].sp) cur.pop();
    lines.push(cur);
    cur = [];
    w = 0;
  };
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i];
    if (a.sp && w === 0 && lines.length) continue; // 折出来的新行不以空格开头；第一行的缩进留着
    const prev = atoms[i - 1];
    const phraseStart = i > 0 && STOPS.includes(prev.t) && !CLOSERS.includes(a.t);
    const closer = a.t.length <= 2 && CLOSERS.includes(a.t[0]) && a.w <= 2;
    const next = atoms[i + 1];
    let brk = false;
    if (w > 0 && !closer) {
      if (w + a.w > max) brk = true;
      else if (phraseStart && w + rest[i] > max && rest[i] <= max && w >= max * 0.3) brk = true;
      else if (OPENERS.includes(a.t) && next && w + a.w + next.w > max) brk = true;
    }
    if (brk) {
      flush();
      if (a.sp) continue;
    }
    if (a.w > max && w === 0) {
      // 一个比整行还长的英文串：只能硬切
      let piece = '';
      let pw = 0;
      for (const ch of a.t) {
        const cw = charWidth(ch.codePointAt(0));
        if (pw + cw > max) {
          cur.push({ t: piece, ...a.style });
          flush();
          piece = '';
          pw = 0;
        }
        piece += ch;
        pw += cw;
      }
      cur.push({ t: piece, ...a.style });
      w = pw;
      continue;
    }
    const last = cur[cur.length - 1];
    if (last && last.style === a.style) {
      last.t += a.t;
      last.sp = last.sp && a.sp;
    } else cur.push({ t: a.t, style: a.style, sp: a.sp });
    w += a.w;
  }
  if (cur.length) flush();
  return lines.map((ln) => ln.map((x) => (x.style ? { t: x.t, ...x.style } : x)));
}

export function hexRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function mixHex(a, b, t) {
  const x = hexRgb(a);
  const y = hexRgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function to256(hex) {
  const [r, g, b] = hexRgb(hex);
  if (Math.max(r, g, b) - Math.min(r, g, b) < 12) {
    const v = Math.round(((r + g + b) / 3 - 8) / 10);
    return v < 0 ? 16 : v > 23 ? 231 : 232 + v;
  }
  const q = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.round((v - 35) / 40));
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

// depth: 24 真彩、8 是 256 色、其余不上色
export function makePen(depth) {
  const on = depth >= 8;
  return {
    depth,
    color: on,
    fg: (hex) => (!on || !hex ? '' : depth >= 24 ? `\x1b[38;2;${hexRgb(hex).join(';')}m` : `\x1b[38;5;${to256(hex)}m`),
    bg: (hex) => (!on || !hex ? '' : depth >= 24 ? `\x1b[48;2;${hexRgb(hex).join(';')}m` : `\x1b[48;5;${to256(hex)}m`),
    bold: on || depth >= 4 ? '\x1b[1m' : '',
    dim: on || depth >= 4 ? '\x1b[2m' : '',
    reset: depth >= 4 ? '\x1b[0m' : '',
  };
}

// 终端画方块字符画稳不稳：老式的 Windows 控制台会把方块字符画成两格宽，那里就只用「带底色的空格」
export function fineGlyphs() {
  if (process.env.NIANLUN_SAFE) return false;
  if (process.platform !== 'win32') return true;
  return !!(process.env.WT_SESSION || process.env.TERM_PROGRAM || process.env.ConEmuANSI || process.env.TERM);
}

export function colorDepth(stream) {
  if (process.env.NO_COLOR) return 1;
  if (!stream.isTTY) return 1;
  let d = 1;
  try {
    d = stream.getColorDepth();
  } catch {}
  if (process.env.COLORTERM === 'truecolor' || process.env.COLORTERM === '24bit') d = 24;
  return d;
}

// ---------- 终端底色 ----------
// 热力图、年轮的浅色格子要和终端底色拉开，所以得知道底色是深是浅。
// 先问终端（OSC 11，xterm、Windows Terminal、iTerm 都会回答），问不到看 COLORFGBG，都没有就当深色。
export const DARK_BG = '#1e1e1e';
export const LIGHT_BG = '#ffffff';

export function luminance(hex) {
  const [r, g, b] = hexRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
export const isLight = (hex) => luminance(hex) > 0.5;

// 终端回答的样子：ESC ] 11 ; rgb:RRRR/GGGG/BBBB  BEL 或 ESC \
export function parseBgReply(s) {
  const m = /\x1b\]11;rgba?:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})/i.exec(String(s));
  if (!m) return null;
  const to8 = (h) => Math.round((parseInt(h, 16) / (16 ** h.length - 1)) * 255);
  return '#' + [m[1], m[2], m[3]].map((h) => to8(h).toString(16).padStart(2, '0')).join('');
}

export function envBg(env = process.env) {
  const c = env.COLORFGBG;
  if (!c) return null;
  const bg = +c.split(';').pop();
  if (!Number.isFinite(bg)) return null;
  return bg === 7 || bg === 15 || (bg >= 9 && bg <= 14) ? LIGHT_BG : DARK_BG;
}

// 问终端底色。只在输入输出都是终端时问，最多等 ms 毫秒；问不到返回 null。
// 问的时候临时进原始模式，问完恢复原样（调用方之后要进原始模式的话自己再进）。
export function queryBg(input = process.stdin, output = process.stdout, ms = 150) {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const wasRaw = !!input.isRaw;
    let got = '';
    let timer;
    const finish = (v) => {
      clearTimeout(timer);
      input.removeListener('data', onData);
      try {
        if (!wasRaw) input.setRawMode(false);
      } catch {}
      input.pause();
      resolve(v);
    };
    const onData = (d) => {
      got += String(d);
      const v = parseBgReply(got);
      if (v) finish(v);
    };
    try {
      input.setRawMode(true);
      input.resume();
      input.on('data', onData);
      output.write('\x1b]11;?\x1b\\');
    } catch {
      return finish(null);
    }
    timer = setTimeout(() => finish(null), ms);
  });
}

export function bytesOf(n) {
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + ' G';
  if (n >= 1024 ** 2) return Math.round(n / 1024 ** 2) + ' M';
  return Math.max(1, Math.round(n / 1024)) + ' K';
}
