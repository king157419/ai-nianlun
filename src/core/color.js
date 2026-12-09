// 颜色小工具：终端、网页、分享图共用。

export function hexRgb(hex) {
  const h = String(hex).replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

// a 和 b 按 t 混合（t=0 是 a，t=1 是 b）
export function mixHex(a, b, t) {
  const x = hexRgb(a);
  const y = hexRgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

// 热力图按哪个量分档：和挑「最忙的一天」同一个量（有你的消息记录就是每天你发了几条，见 stats.js 的 heat）；旧报告没有 heat 就用动静
export const heatOf = (S) => S.heat || S.cal;

// 热力图分五档：0 没来，1–4 越来越忙（按有动静那些天的四分位切）
export function heatLevels(cal) {
  const vals = cal.filter((x) => x > 0).sort((a, b) => a - b);
  const q = (p) => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] || 1;
  const t = [q(0.25), q(0.5), q(0.8)];
  return cal.map((x) => (x <= 0 ? 0 : x <= t[0] ? 1 : x <= t[1] ? 2 : x <= t[2] ? 3 : 4));
}

// GitHub 式的周格子：一列一周（周一在最上面），返回 1 月 1 日是周几、一共几列、第 i 天落在哪一格
export function weekGrid(year, n) {
  const wd0 = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
  return { wd0, cols: Math.ceil((wd0 + n) / 7), at: (i) => ({ x: Math.floor((wd0 + i) / 7), y: (wd0 + i) % 7 }) };
}

// 某一档热力格的颜色
export function heatColor(level, ink, paper, empty) {
  if (!level) return empty;
  return mixHex(paper, ink, [0, 0.3, 0.52, 0.76, 1][level]);
}

// 一周七天的柱高（0–1）：七天往往差不多高，以最少的那天为基线画（最少那天留一截矮柱），差别才看得出来；
// 百分比另外照实写。终端和网页共用。
export function weekHeights(shares) {
  const lo = Math.min(...shares);
  const hi = Math.max(...shares);
  return shares.map((v) => (hi > lo ? 0.18 + (0.82 * (v - lo)) / (hi - lo) : 1));
}
