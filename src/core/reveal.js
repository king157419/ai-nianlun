// 称号揭晓：终端（src/cli/render.js）和网页（web/album.js）共用的节奏和「你还点亮了这几个」。
// 不引别的文件：网页导出单文件时直接拼进去。

// 节奏（毫秒）：「这一年，你是……」之后停 1.7 秒；称号一个字 300 毫秒；出完停一下，判词慢慢浮出来，再过一会儿证据浮出来
export const REVEAL = { pause: 1700, per: 300, gap: 450, fade: 750, lag: 500 };
export const revealMs = (n) => REVEAL.pause + n * REVEAL.per + REVEAL.gap + REVEAL.lag + REVEAL.fade;
// 揭晓进行到 ms 毫秒时：称号打出了几个字、判词和证据各亮到几成（0–1）
export function revealAt(n, ms) {
  const R = REVEAL;
  const done = R.pause + n * R.per + R.gap;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  return { typed: ms < R.pause ? 0 : Math.min(n, Math.floor((ms - R.pause) / R.per) + 1), quip: clamp((ms - done) / R.fade), proof: clamp((ms - done - R.lag) / R.fade) };
}

// 揭晓页「你还点亮了这几个」：除了现在的年度称号，别的点亮了的（没点亮的不在 choices 里，界面上一律不出现）
export function otherTitles(card) {
  if (!card || !card.choices) return [];
  return card.choices.filter((c) => c.id !== card.tid && c.name !== card.big);
}
