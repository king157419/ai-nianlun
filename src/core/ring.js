// 年轮的几何：一个月一圈，这个月动静越大圈越厚；某几天特别忙，那个方向就鼓出来一点。
// 只算形状（各圈边界在每个角度上的半径，0 到 1），怎么画由终端和网页各自决定。

import { monthDays } from './time.js';

// 稳定的伪随机：同样的数据每次画出来一样
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 平滑的环形噪声：几个低频正弦叠起来
function ringNoise(rand, n, amp) {
  const waves = [];
  for (let k = 1; k <= 4; k++) waves.push({ k: k + Math.floor(rand() * 2), ph: rand() * Math.PI * 2, a: amp / k });
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    let v = 0;
    for (const w of waves) v += Math.sin(th * w.k + w.ph) * w.a;
    out[i] = v;
  }
  return out;
}

// months: 12 个月各自的分量；cal: 全年每天的分量；n: 一圈取多少个角度
// 返回 { bounds: 13 条边界（每条 n 个半径）, weight: 12 个月的相对厚度, empty: 哪些月没有数据 }
export function ringGeometry(months, cal, year, n = 360, growth = 12) {
  const md = monthDays(year);
  const core = 0.07; // 树心
  const hair = 0.012; // 没来的月份只留一道细线
  const w = months.map((m) => (m > 0 ? Math.sqrt(m) : 0));
  const sumW = w.reduce((a, b) => a + b, 0);
  const emptyCount = w.filter((x) => x === 0).length;
  const usable = 1 - core - emptyCount * hair - 0.02;
  const minThick = 0.028;
  let thick = w.map((x) => (x > 0 ? (sumW ? (x / sumW) * usable : 0) : hair));
  // 太薄的圈垫厚一点，再整体缩回去
  let total = 0;
  thick = thick.map((t, i) => {
    const v = w[i] > 0 ? Math.max(t, minThick) : t;
    total += v;
    return v;
  });
  const scale = (1 - core - 0.02) / total;
  thick = thick.map((t) => t * scale);

  let seed = year * 131;
  for (let i = 0; i < 12; i++) seed = (seed * 31 + Math.round(months[i] || 0)) >>> 0;
  const rand = rng(seed);
  const base = ringNoise(rand, n, 0.012);

  const bounds = [];
  let cur = new Float32Array(n);
  for (let i = 0; i < n; i++) cur[i] = core * (1 + base[i] * 2);
  bounds.push(cur);

  let dayStart = 0;
  for (let m = 0; m < 12; m++) {
    const days = md[m];
    const g = Math.max(0, Math.min(1, growth - m)); // 生长动画：这一圈长出了几成
    const next = new Float32Array(n);
    // 这个月每天的值，绕一圈铺开（正上方是 1 号，顺时针）
    let mean = 0;
    let act = 0;
    for (let d = 0; d < days; d++) {
      mean += cal[dayStart + d] || 0;
      if (cal[dayStart + d] > 0) act++;
    }
    mean = mean / days || 1;
    // 这个月只来了两三天的话，别让那两三天把整圈顶成怪形状
    const damp = Math.min(1, act / 12);
    const wob = ringNoise(rand, n, 0.1);
    for (let i = 0; i < n; i++) {
      let f = 1;
      if (w[m] > 0) {
        const pos = (i / n) * days;
        const d0 = Math.floor(pos) % days;
        const d1 = (d0 + 1) % days;
        const fr = pos - Math.floor(pos);
        const v = ((cal[dayStart + d0] || 0) * (1 - fr) + (cal[dayStart + d1] || 0) * fr) / mean;
        // 忙的那几天鼓出来，闲的日子收进去，幅度压一压免得太夸张
        f = 1 + (0.62 + 0.38 * Math.min(2.6, Math.sqrt(v)) - 1) * damp + wob[i] * (0.45 + 0.55 * damp);
      }
      next[i] = cur[i] + thick[m] * f * g;
    }
    // 把边界抹匀一点，像木头而不像锯齿
    const sm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -3; k <= 3; k++) s += next[(i + k + n) % n];
      sm[i] = s / 7;
    }
    bounds.push(sm);
    cur = sm;
    dayStart += days;
  }
  // 归一：最外圈最大半径压到 1 以内
  let max = 0;
  for (let i = 0; i < n; i++) if (bounds[12][i] > max) max = bounds[12][i];
  const k = max > 0.985 ? 0.985 / max : 1;
  if (k !== 1) for (const b of bounds) for (let i = 0; i < n; i++) b[i] *= k;

  return { bounds, weight: thick, empty: w.map((x) => x === 0), n };
}

// 某个半径、角度落在第几圈（终端里逐格判断用）。角度 0 在正上方，顺时针。返回 -1 树心、0..11 月份、12 圈外。
export function ringAt(geo, r, theta) {
  const n = geo.n;
  let i = Math.round((theta / (Math.PI * 2)) * n) % n;
  if (i < 0) i += n;
  if (r < geo.bounds[0][i]) return -1;
  for (let m = 0; m < 12; m++) if (r < geo.bounds[m + 1][i]) return m;
  return 12;
}
