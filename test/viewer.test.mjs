import test from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STYLE_IDS } from '../src/core/panel.js';
import { demoReport } from '../src/node/demo.js';
import { LEAVE_SEQ } from '../src/cli/keys.js';
import { heatShade, paint, themeOf } from '../src/cli/render.js';
import { isLight, makePen, parseBgReply, strWidth } from '../src/cli/term.js';
import { buildPages, footerText, pageRows } from '../src/cli/viewer.js';
import { setLang } from '../src/core/i18n.js';
import { decide } from '../src/cli/keys.js';

const report = demoReport({ year: 2026 });
const books = [report.all, ...report.books];
const width = (r) => (r.indent || 0) + r.segs.reduce((w, s) => w + strWidth(s.t), 0);

test('翻页顺序（14 页）：封面 → 猜一猜 → 口头禅 → 各家与模型 → … → 称号揭晓 → 片尾；没有成绩单（剧透）和单独的分享页', () => {
  const pages = buildPages(report, report.all);
  assert.strictEqual(pages.length, 14);
  assert.deepStrictEqual(
    pages.map((p) => (p.guess ? 'guess' : p.card.id)),
    ['cover', 'guess', 'catch', 'rank', 'cost', 'heat', 'night', 'projects', 'commands', 'versus', 'trivia', 'file', 'title', 'credits']
  );
  assert.strictEqual(pages[1].card, report.all.guess);
  assert.deepStrictEqual([...new Set(pages.map((p) => p.id))], ['card']);
  // 揭晓动画：封面和花费的大数字滚动、称号揭晓、片尾字幕
  assert.deepStrictEqual(pages.filter((p) => p.fx).map((p) => p.fx), ['roll', 'roll', 'title', 'credits']);
  // 称号揭晓页：揭晓完再按一下列出点亮的别的称号（同一页，不多占一页）
  assert.strictEqual(pages.find((p) => p.fx === 'title').more, false);
  // 默认那一屏只有成绩单
  assert.deepStrictEqual(buildPages(report, report.all, true).map((p) => p.id), ['score']);
});

test('终端没有 S 换风格：底栏哪页都不写 S；原来「详细」多出的几块各是一页卡片，跟在成绩单后面', () => {
  const pages = buildPages(report, report.all);
  for (let k = 0; k < pages.length; k++) {
    assert.strictEqual(decide('s', { page: k, total: pages.length, busy: false }).type, 'hint');
    const plain = footerText({ page: k, style: 0 }, pages.length, 120, false).parts.map(([a, b]) => a + b).join(' · ');
    assert.ok(!/S |简约|详细/.test(plain), plain);
  }
  const ids = pages.filter((p) => p.id === 'card').map((p) => p.card.id);
  for (const id of ['projects', 'commands', 'rank', 'file']) assert.ok(ids.includes(id), '缺独立页 ' + id);
  // 卡片页不跟风格变：简约、详细下同一张卡画出来一模一样
  const o = { fine: true, color: true, bg: '#1e1e1e', cols: 100, rows: 40 };
  const same = (k) => STYLE_IDS.map((st) => JSON.stringify(pageRows(pages, k, st, report, report.all, o)));
  for (let k = 0; k < pages.length; k++) assert.strictEqual(new Set(same(k)).size, 1, pages[k].id);
  // 分享页并进片尾：最后一行写怎么出分享图、存这一页、去网页版
  const end = pageRows(pages, pages.length - 1, 'minimal', report, report.all, o).map((r) => r.segs.map((s) => s.t).join('').trim());
  assert.strictEqual(end[end.length - 1], '回车 生成分享图 · P 存这一页 · W 浏览器看完整版');
});

test('每一页、每种风格、上色和不上色：80 列以内，没有阴影字和 + * # 填充', () => {
  for (const b of books) {
    const pages = buildPages(report, b);
    for (const style of STYLE_IDS) {
      for (const [color, fine] of [[true, true], [false, true], [true, false], [false, false]]) {
        const pen = makePen(color ? 24 : 1);
        for (let k = 0; k < pages.length; k++) {
          const rows = pageRows(pages, k, style, report, b, { fine, color, bg: '#1e1e1e', cols: 80, rows: 30 });
          for (const r of rows) assert.ok(width(r) <= 76, `${b.id}/${style}/${pages[k].id} 太宽 ${width(r)}`);
          const s = rows.map((r) => paint(r, themeOf(b, false), pen)).join('\n');
          assert.ok(!/[░▒▓]/.test(s), `${b.id}/${style}/${pages[k].id} 有阴影字`);
          assert.ok(!/[+*#]{2,}/.test(s), `${b.id}/${style}/${pages[k].id} 有符号填充`);
          if (!color) assert.ok(!/\x1b/.test(s), '不上色时不该有控制字符');
        }
      }
    }
  }
});

test('底栏：写清楚怎么翻页、退出，带页码，放得进 80 列；没有 S', () => {
  const plain = (f) => f.parts.map(([k, v]) => k + v).join(' · ');
  // 第一页写全：回车、←、P、W、Q；别的页只写「回车 下一页」
  const f = footerText({ page: 0, style: 1 }, 12, 80, false);
  const s = plain(f);
  for (const w of ['回车', '下一页', '←', '上一页', 'P', 'W', 'Q', '退出']) assert.ok(s.includes(w), w + ' 不在底栏：' + s);
  assert.ok(!/S |简约|详细/.test(s), s);
  assert.strictEqual(f.pg, '1/12');
  assert.ok(strWidth('  ' + s) + strWidth(f.pg) + 2 <= 80);
  assert.strictEqual(plain(footerText({ page: 2, style: 1 }, 12, 80, false)), '回车 下一页');
  assert.strictEqual(footerText({ page: 2, style: 1 }, 12, 80, false).pg, '3/12');
  assert.strictEqual(plain(footerText({ page: 5 }, 12, 80, false, false, { more: true })), '回车 还点亮了哪些');
  assert.strictEqual(plain(footerText({ page: 11, style: 0 }, 12, 80, false)), '回车 生成分享图');
  setLang('en');
  assert.strictEqual(plain(footerText({ page: 2 }, 12, 80, false)), 'Enter next');
  setLang('zh');
  // 窄窗口换短的说法
  const n = footerText({ page: 0, style: 0 }, 12, 50, false);
  assert.ok(strWidth('  ' + plain(n)) + strWidth(n.pg) + 2 <= 50, plain(n));
  // 提示消息临时顶掉操作说明
  assert.strictEqual(footerText({ page: 0, style: 0, msg: '已经是最后一页' }, 12, 80, false).parts[0][0], '已经是最后一页');
});

test('80×24 的小窗口：中英文、每一本、每一页都一屏放得下（不用滚动、不截断）', () => {
  for (const L of ['zh', 'en']) {
    setLang(L);
    const r = demoReport({ lang: L });
    for (const b of [r.all, ...r.books]) {
      const pages = buildPages(r, b);
      for (let k = 0; k < pages.length; k++) {
        const rows = pageRows(pages, k, 'minimal', r, b, { fine: true, color: true, bg: '#1e1e1e', cols: 80, rows: 24 });
        assert.ok(rows.length <= 21, `${L}/${b.id}/${pages[k].card ? pages[k].card.id : pages[k].id} 有 ${rows.length} 行，放不下`);
        for (const row of rows) assert.ok(width(row) <= 76, `${L}/${b.id}/${k} 太宽`);
      }
    }
  }
  setLang('zh');
});

test('终端底色：解析 OSC 11 回答；深浅底上没来的格子和最浅一档分得开', () => {
  assert.strictEqual(parseBgReply('\x1b]11;rgb:ffff/ffff/ffff\x1b\\'), '#ffffff');
  assert.strictEqual(parseBgReply('\x1b]11;rgb:1e1e/1f1f/2424\x07'), '#1e1f24');
  assert.strictEqual(parseBgReply('乱七八糟'), null);
  assert.ok(isLight('#fafafa') && !isLight('#1e1e1e'));
  const dist = (a, b) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
  for (const bg of ['#1e1e1e', '#ffffff', '#fbfaf7', '#002b36']) {
    const empty = heatShade(0, '#a2614a', bg);
    assert.ok(dist(empty, bg) >= 12, bg + ' 空格和底色分不开');
    assert.ok(dist(heatShade(1, '#a2614a', bg), empty) >= 30, bg + ' 最浅一档和空格分不开');
  }
});

// 真的起一个进程：假装是终端，往标准输入写按键，看它怎么反应
test('nianlun story 按键序列跑通：Enter 不退出、S 只提示不换东西、点击翻页、q 退出并恢复终端', async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const child = spawn(process.execPath, [path.join(root, 'test/helpers/fake-tty.mjs'), 'story', '--demo'], { cwd: root, env: { ...process.env, NO_COLOR: '', COLORTERM: 'truecolor' } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', () => {});
  let code = null;
  const exited = new Promise((r) => child.on('exit', (c) => r((code = c))));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const t0 = Date.now();
  while (!out.includes('\x1b[?1049h') && Date.now() - t0 < 10000) await sleep(50);
  assert.ok(out.includes('\x1b[?1000h\x1b[?1006h'), '没开鼠标上报');
  // 第一下跳过进场动画；S 不再换风格
  const keys = ['s', 's', '\r', '\r', 'S', '\x1b[<0;20;10M\x1b[<0;20;10m', '\r', '\x1b[D'];
  for (const k of keys) {
    child.stdin.write(k);
    await sleep(400);
  }
  assert.strictEqual(code, null, 'Enter 之后程序不该退出');
  assert.ok(!out.includes('已换成'), '按 S 不该换风格');
  assert.ok(/\x1b\[30;\d+H.*?[2-9]\/\d+/.test(out.slice(-3000)), '翻页后页码该往前走');
  child.stdin.write('q');
  await Promise.race([exited, sleep(5000)]);
  assert.strictEqual(code, 0);
  assert.ok(out.slice(out.lastIndexOf('\x1b[?1049h')).includes(LEAVE_SEQ), '退出时没恢复终端');
});
