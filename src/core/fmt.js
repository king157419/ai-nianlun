// 数字、日期、钟点、模型名的写法。按当前语言走：中文 1.2 万 / 3.4 亿，英文 12K / 1.2M / 3.4B。
import { getLang } from './i18n.js';

const en = () => getLang() === 'en';

function trim1(x) {
  return x >= 100 ? String(Math.round(x)) : x.toFixed(1).replace(/\.0$/, '');
}

export function num(n) {
  n = Math.round(n || 0);
  if (en()) {
    if (n >= 1e9) return trim1(n / 1e9) + 'B';
    if (n >= 1e6) return trim1(n / 1e6) + 'M';
    if (n >= 1e4) return trim1(n / 1e3) + 'K';
    return n.toLocaleString('en-US');
  }
  if (n >= 1e8) return trim1(n / 1e8) + ' 亿';
  if (n >= 1e5) return trim1(n / 1e4) + ' 万';
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万';
  return n.toLocaleString('en-US');
}

// num() 用的单位：[除数, 后缀]
function unitOf(n) {
  if (en()) return n >= 1e9 ? [1e9, 'B'] : n >= 1e6 ? [1e6, 'M'] : n >= 1e4 ? [1e3, 'K'] : [1, ''];
  return n >= 1e8 ? [1e8, ' 亿'] : n >= 1e4 ? [1e4, ' 万'] : [1, ''];
}

// 「总量 − 其余几项」写成和 num(total) 对得上的样子：
// 3.6 亿 = 3.5 亿 + 14 万 + 755 万，而不是各自四舍五入成 3.6 = 3.4 + …（看着像算错）。
// 剩下的这项和总量同一个单位时，从「写出来的总量」里减，保证读者心算加得回去。
export function numRest(total, others) {
  const sum = others.reduce((x, y) => x + y, 0);
  const rest = Math.max(0, total - sum);
  const [d1] = unitOf(Math.round(total));
  const [d2, suf] = unitOf(Math.round(rest));
  if (d1 !== d2 || d1 === 1) return num(rest);
  const shown = +trim1(Math.round(total) / d1);
  return trim1(Math.max(0, shown - sum / d1)) + suf;
}

// 1 : N 的写法
export function ratioText(r) {
  if (!r) return '';
  return '1 : ' + (r >= 10 ? Math.round(r).toLocaleString('en-US') : r.toFixed(1).replace(/\.0$/, ''));
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 月份的短写：中文「5月」，英文「May」
export const monthName = (m) => (en() ? MON[m] : m + 1 + '月');

// 'YYYY-MM-DD' → 中文「5 月 27 日」，英文「May 27」
export function dateOf(key) {
  if (!key) return '';
  return en() ? MON[+key.slice(5, 7) - 1] + ' ' + +key.slice(8, 10) : +key.slice(5, 7) + ' 月 ' + +key.slice(8, 10) + ' 日';
}

// 一段日子「11 月 17 日–23 日」「9 月 29 日–10 月 5 日」/「Nov 17–23」「Sep 29–Oct 5」
export function spanText(a, b) {
  const ma = +a.slice(5, 7);
  const mb = +b.slice(5, 7);
  const db = +b.slice(8, 10);
  if (en()) return dateOf(a) + '–' + (ma === mb ? db : dateOf(b));
  return ma + ' 月 ' + +a.slice(8, 10) + ' 日–' + (ma === mb ? '' : mb + ' 月 ') + db + ' 日';
}

// 「是平常的几倍」：10 倍以上取整，以下留一位小数（2.0 写成 2）
export const timesText = (x) => (x >= 10 ? String(Math.round(x)) : x.toFixed(1).replace(/.0$/, ''));

// 'YYYY-MM-DD' → 中文「5/27」，英文「May 27」
export function mdOf(key) {
  if (!key) return '';
  return en() ? MON[+key.slice(5, 7) - 1] + ' ' + +key.slice(8, 10) : +key.slice(5, 7) + '/' + +key.slice(8, 10);
}

const WEEK_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK_EN_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// 0 = 周日
export function weekday(i, full = false) {
  return (en() ? (full ? WEEK_EN_FULL : WEEK_EN) : WEEK_ZH)[i] || '';
}

// 'YYYY-MM-DD' → 「5/27 周三」/「Wed, May 27」
export function dayText(key) {
  if (!key) return '—';
  const wd = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10))).getUTCDay();
  return en() ? weekday(wd) + ', ' + mdOf(key) : mdOf(key) + ' ' + weekday(wd);
}

// 一天里的某个钟点，说人话：中文「下午 3 点」，英文「3 PM」
export function hourText(h) {
  if (en()) {
    if (h === 0) return 'midnight';
    if (h === 12) return 'noon';
    return (h % 12) + (h < 12 ? ' AM' : ' PM');
  }
  // 一晚算到早上 6 点（和最晚收工同一条规矩），所以 5 点多也叫凌晨
  const w = h < 6 ? '凌晨' : h < 9 ? '早上' : h < 12 ? '上午' : h < 13 ? '中午' : h < 18 ? '下午' : h < 22 ? '晚上' : '深夜';
  return w + ' ' + (h > 12 ? h - 12 : h) + ' 点';
}

// 「几点几分」：中文「下午 3:05」，英文「3:05 PM」
export function clockWord(h, min) {
  const mm = String(min).padStart(2, '0');
  if (en()) return (h % 12 || 12) + ':' + mm + (h < 12 ? ' AM' : ' PM');
  return hourText(h).replace(/ (\d+) 点$/, ' $1:' + mm);
}

export function hoursOf(ms) {
  const h = ms / 3600000;
  const v = h >= 10 ? String(Math.round(h)) : h >= 1 ? h.toFixed(1).replace(/\.0$/, '') : '';
  if (v) return en() ? v + (v === '1' ? ' hour' : ' hours') : v + ' 小时';
  const m = Math.max(1, Math.round(ms / 60000));
  return en() ? m + ' min' : m + ' 分钟';
}

export function pct(x) {
  const p = x * 100;
  if (p >= 99.5) return '100%';
  if (p < 1) return en() ? '<1%' : '不到 1%';
  return Math.round(p) + '%';
}

// 'claude-opus-5-5' → 'Opus 5.5'；'gpt-5.6-sol' → 'GPT-5.6 Sol'；Ollama 的「名字:标签」'gpt-oss:20b' → 'GPT OSS 20B'
export function prettyModel(m) {
  if (!m) return '';
  let s = m.replace(/^claude-/, '').replace(/:latest$/i, '').replace(/:/g, '-').replace(/-(latest|preview|exp|high|medium|low|xhigh|short|long)$/i, '');
  // 4-8 → 4.8（只合并两段都是 1–2 位数字的）
  s = s.replace(/(\d{1,2})-(\d{1,2})(?=$|-)/g, '$1.$2');
  const parts = s.split('-').filter(Boolean);
  const out = parts.map((p) => {
    if (/^(gpt|glm|llm|ai|oss)$/i.test(p)) return p.toUpperCase();
    if (/^\d+(\.\d+)?b$/i.test(p)) return p.toUpperCase(); // 参数量 20b → 20B
    if (/^[a-z]/.test(p)) return p[0].toUpperCase() + p.slice(1);
    return p;
  });
  let r = out.join(' ');
  r = r.replace(/^GPT (\d)/, 'GPT-$1').replace(/^GLM (\d)/, 'GLM-$1');
  return r;
}

const ACT_ZH = { read: '读文件', edit: '改文件', write: '写新文件', run: '跑命令', search: '搜代码', web: '上网查', agent: '派帮手', browser: '开浏览器', plan: '列计划', skill: '用技能', mcp: '用外接工具', image: '画图', other: '别的活' };
const ACT_EN = { read: 'Reading files', edit: 'Editing files', write: 'Writing files', run: 'Running commands', search: 'Searching code', web: 'Web search', agent: 'Sub-agents', browser: 'Browsing', plan: 'Planning', skill: 'Skills', mcp: 'MCP tools', image: 'Images', other: 'Other' };
export const actName = (k) => (en() ? ACT_EN : ACT_ZH)[k] || '';

// 「{高亮}普通」这种写法拆成片段，两个界面共用
export function segments(line) {
  const out = [];
  const re = /\{([^}]*)\}/g;
  let last = 0;
  let m;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push({ t: line.slice(last, m.index) });
    out.push({ t: m[1], hi: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ t: line.slice(last) });
  return out;
}

export function plain(line) {
  return line.replace(/[{}]/g, '');
}

// 钱：中文按人民币，英文按美元（金额本来就是按美元价算的，再按固定汇率折成人民币）
export const USD_CNY_RATE = 6.7; // 和 price.js 的 USD_CNY 同一个数（有测试盯着）
export function money(cny) {
  if (en()) {
    const usd = cny / USD_CNY_RATE;
    return '$' + (usd >= 10 ? Math.round(usd).toLocaleString('en-US') : usd.toFixed(2));
  }
  return '¥' + Math.round(cny).toLocaleString('en-US');
}
