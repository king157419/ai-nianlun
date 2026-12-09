import test from 'node:test';
import assert from 'node:assert';
import { addEvent, mergeShard, newShard } from '../src/core/shard.js';
import { estTokens } from '../src/core/text.js';
import { makeClock } from '../src/core/time.js';
import { buildStats } from '../src/core/stats.js';
import { heroOf, minimalSVG, normStyle, panelData, saidParts, scoreGrid, STYLE_IDS, styledShareSVG, styleName } from '../src/core/panel.js';
import { ratioText } from '../src/core/fmt.js';
import { setLang } from '../src/core/i18n.js';
import { demoReport } from '../src/node/demo.js';
import { minimalRows, rollText, styleRows, W } from '../src/cli/styles.js';
import { paint, themeOf } from '../src/cli/render.js';
import { makePen, strWidth } from '../src/cli/term.js';

const report = demoReport({ year: 2026 });
const books = [report.all, ...report.books];
const width = (r) => (r.indent || 0) + r.segs.reduce((w, s) => w + strWidth(s.t), 0);
const txt = (rows) => rows.map((r) => r.segs.map((s) => s.t).join('')).join('\n');

test('估算令牌：中文一字约 1 个，英文约 4 个字符 1 个，空白不算', () => {
  assert.strictEqual(estTokens('帮我看看这个报错'), 8);
  assert.strictEqual(estTokens('abcdefgh'), 2);
  assert.strictEqual(estTokens('fix  the\nbug'), 9 / 4);
  assert.strictEqual(estTokens('改一下 README'), 3 + 6 / 4);
  assert.strictEqual(estTokens(''), 0);
});

test('你说了多少：shard 里累加你打的字估出的令牌，合并时相加，不算子代理和 AI 的话', () => {
  const clock = makeClock('Asia/Shanghai');
  const t = Date.UTC(2026, 4, 1, 4);
  const a = newShard('x');
  addEvent(a, { k: 'u', t, sid: 's', text: '帮我看看这个报错' }, clock, 2026);
  addEvent(a, { k: 'u', t: t + 1000, sid: 's', text: 'abcdefgh', sub: true }, clock, 2026); // 子代理的不算
  addEvent(a, { k: 'a', t: t + 2000, sid: 's', out: 800, in: 50000, cr: 900000 }, clock, 2026);
  const b = newShard('x');
  addEvent(b, { k: 'u', t: t + 5000, sid: 's2', text: 'fix the login bug please' }, clock, 2026);
  mergeShard(a, b);
  assert.strictEqual(a.n.utok, 8 + 20 / 4);
  let S = buildStats(a, { year: 2026, name: 'x' });
  assert.strictEqual(S.totals.utok, 13);
  assert.strictEqual(S.said.it, 800);
  assert.strictEqual(S.said.ratio, 0); // 说得太少（不到 20 个令牌）不算比例
  addEvent(a, { k: 'u', t: t + 9000, sid: 's', text: '这个函数太长了，帮我拆成三个小函数' }, clock, 2026);
  S = buildStats(a, { year: 2026, name: 'x' });
  assert.strictEqual(S.said.you, 13 + 17);
  assert.ok(Math.abs(S.said.ratio - 800 / 30) < 1e-9);
  const old = newShard('y');
  delete old.n.utok;
  assert.strictEqual(buildStats(old, { year: 2026, name: 'y' }).said.you, 0);
});

test('你说了多少：放进成绩单、卡片、分享图', () => {
  for (const b of books) {
    assert.ok(b.stats.said.ratio > 0, b.id);
    assert.ok(b.summary.rows.some((r) => r.k === '你说' && r.v.startsWith('约 ') && r.v.includes('token')), b.id);
    const vs = b.cards.find((c) => c.id === 'versus');
    assert.ok(vs && /^1:\d/.test(vs.big) && vs.line.includes('你打 1 个 token'), b.id);
  }
  assert.strictEqual(ratioText(30.4), '1 : 30');
  assert.strictEqual(ratioText(2.25), '1 : 2.3');
  const parts = saidParts(panelData(report, report.all));
  assert.deepStrictEqual(parts.map((p) => p.k), ['你说了', '它回了', '你说 : 它回']);
  assert.ok(parts[0].v.startsWith('约 '));
});

test('只剩两套风格：简约 / 详细；旧名字当别名认', () => {
  assert.deepStrictEqual(STYLE_IDS, ['minimal', 'detailed']);
  assert.strictEqual(styleName('minimal'), '简约');
  assert.strictEqual(styleName('detailed'), '详细');
  setLang('en');
  assert.strictEqual(styleName('minimal'), 'Minimal');
  assert.strictEqual(styleName('detailed'), 'Detailed');
  setLang('zh');
  for (const [a, b] of [['usage', 'minimal'], ['album', 'detailed'], ['receipt', 'minimal'], ['heat', 'minimal'], ['MINIMAL', 'minimal'], ['detailed', 'detailed']]) assert.strictEqual(normStyle(a), b, a);
  assert.strictEqual(normStyle('nope'), null);
});

test('终端成绩单（只有简约这一张）：≤ 80 列、24 行窗口放得下；文字行不铺底色；--style 不影响终端', () => {
  const pen = makePen(24);
  for (const b of books) {
    for (const fine of [true, false]) {
      for (const color of [true, false]) {
        const o = { fine, color };
        const mini = minimalRows(report, b, o);
        for (const r of mini) assert.ok(2 + width(r) <= 80, `${b.id} 太宽 ${width(r)}：${r.segs.map((s) => s.t).join('')}`);
        // 能用方块字的终端里热力图四行高，24 行的窗口放得下；老式控制台热力图七行，也不超过 30 行
        assert.ok(mini.length + 3 <= (fine ? 24 : 30), `${b.id} 简约太高 ${mini.length}`);
        assert.strictEqual(txt(styleRows('detailed', report, b, o)), txt(mini), b.id + ' 终端没有详细成绩单');
        const s = mini.filter((r) => !r.art).map((r) => paint(r, themeOf(b, false, null), pen)).join('\n');
        assert.ok(!/\x1b\[48;/.test(s), b.id + ' 文字行不该铺底色');
      }
    }
  }
});

test('不上色时：没有控制字符', () => {
  const pen = makePen(1);
  for (const rows of [minimalRows(report, report.all, { fine: true, color: false }), minimalRows(report, report.all, { fine: false, color: false })]) {
    const s = rows.map((r) => paint(r, themeOf(report.all, false), pen)).join('\n');
    assert.ok(!/\x1b/.test(s));
  }
});

test('主角数字是消息数，会话数作配角；叫法分清「消息」「会话」', () => {
  const P = panelData(report, report.all);
  const T = report.all.stats.totals;
  const hero = heroOf(P);
  assert.strictEqual(hero.big, T.u.toLocaleString('en-US'));
  assert.strictEqual(hero.unit, '条消息');
  assert.ok(T.u > T.sessions, '消息该比会话多');
  const grid = scoreGrid(P);
  assert.deepStrictEqual(grid[0], ['会话', T.sessions + ' 个', true]);
  assert.strictEqual(grid.length, 8);
  assert.strictEqual(new Set(grid.map((c) => c[0])).size, 8, '有重复的键');
  const s = txt(minimalRows(report, report.all, { fine: true, color: true }));
  assert.ok(s.includes('你今年给 AI 发了') && s.includes('条消息') && s.includes('会话'));
  assert.ok(!/对话|最常在|找它/.test(s), '不再说「对话」「最常在…找它」');
  assert.ok(s.includes('最晚收工'));
  setLang('en');
  const en = txt(minimalRows(report, report.all, { fine: true, color: true }));
  assert.ok(en.includes('This year you sent AI') && en.includes('messages') && en.includes('Sessions'));
  setLang('zh');
});

test('进场动画：数字从 0 滚到最终值，热力图按周从左往右铺开', () => {
  assert.strictEqual(rollText('2.9 亿', 1), '2.9 亿');
  assert.strictEqual(rollText('2.8 亿', 0.5), '1.4 亿');
  assert.strictEqual(rollText('¥2,218', 0.5), '¥1,109');
  assert.strictEqual(rollText('285 天', 0), '0 天');
  const end = txt(minimalRows(report, report.all, { fine: true, color: true, t: 1 }));
  const mid = txt(minimalRows(report, report.all, { fine: true, color: true, t: 0.3 }));
  const start = txt(minimalRows(report, report.all, { fine: true, color: true, t: 0 }));
  assert.notStrictEqual(mid, end);
  const cells = (s) => (s.match(/[▀▄]/g) || []).length;
  assert.ok(cells(start) < cells(mid) && cells(mid) < cells(end), [cells(start), cells(mid), cells(end)].join(' '));
  assert.ok(W <= 78);
});

test('分享图：简约和详细两张，自包含、不带项目名和文件名；主角是消息数', () => {
  for (const b of books) {
    for (const style of STYLE_IDS) {
      const svg = styledShareSVG(report, b, { style });
      assert.ok(svg.startsWith('<svg') && svg.includes('width="1080" height="1350"'), style);
      assert.ok(!/href=|url\(http/.test(svg));
      for (const p of b.stats.projects) assert.ok(!svg.includes('>' + p.name) && !svg.includes(p.name + '<'), b.id + '/' + style + ' 露了项目名 ' + p.name);
      for (const f of b.stats.topFiles || []) assert.ok(!svg.includes(f.name), b.id + '/' + style + ' 露了文件名 ' + f.name);
    }
  }
  const svg = minimalSVG(report, report.all);
  assert.ok(svg.includes(report.all.stats.totals.u.toLocaleString('en-US')) && svg.includes('条消息'));
  assert.ok(svg.includes(report.all.title.name) && svg.includes(report.all.title.quip));
  assert.strictEqual(styledShareSVG(report, report.all, { style: 'usage' }), svg, '旧名字也出简约');
});
