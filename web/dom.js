// 网页版的几样 DOM 小工具：画册和三套备选风格共用。
import { segments } from '../src/core/fmt.js';
import { rollText } from '../src/core/panel.js';

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs)
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return el;
}

// 「{84%}」这种花括号里的字加粗（画册里换成强调色）
export function rich(line, tag = 'b') {
  return segments(line).map((s) => (s.hi ? h(tag, null, s.t) : s.t));
}

export function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('bye'), 2300);
  setTimeout(() => t.remove(), 2800);
}

// 数字从 0 滚到最终值（进场时）
export const R = (text, cls = '') => h('span', { class: 'roll ' + cls, 'data-v': text }, text);
export function rollIn(root, ms = 900, delay = 0) {
  const els = [...root.querySelectorAll('.roll')];
  if (!els.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of els) el.textContent = rollText(el.dataset.v, 0);
  const t0 = performance.now() + delay;
  const tick = (now) => {
    const t = Math.max(0, Math.min(1, (now - t0) / ms));
    const e = 1 - Math.pow(1 - t, 3);
    for (const el of els) el.textContent = rollText(el.dataset.v, e);
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
