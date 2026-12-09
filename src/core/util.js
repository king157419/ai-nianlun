// 零碎小工具

// 把字符串压成一个 53 位以内的数字，用来做「见过没有」的集合，比存原字符串省内存
export function h53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function countLines(s) {
  if (!s || typeof s !== 'string') return 0;
  let n = 1;
  for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) n++;
  return n;
}

// 模型名收拾干净：去掉 [1m] 这类后缀、日期尾巴、供应商前缀
export function cleanModel(m) {
  if (!m || typeof m !== 'string') return '';
  m = m.trim().replace(/\[[^\]]*\]$/, '');
  if (!m || m.startsWith('<')) return '';
  m = m.replace(/^(models\/|anthropic[./]|openai[./]|google[./]|us\.anthropic\.)/i, '');
  m = m.replace(/-\d{8}$/, '').replace(/@\d{8}$/, '');
  return m.slice(0, 48);
}
