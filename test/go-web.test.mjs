// 终端默认变短、处处看得到怎么去网页版；分享图把图片放进剪贴板；网页版读取进度按字节走
import test from 'node:test';
import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoReport } from '../src/node/demo.js';
import { serve } from '../src/node/server.js';
import { decide } from '../src/cli/keys.js';
import { buildPages, footerText, pageRows } from '../src/cli/viewer.js';
import { barTarget, imageClipCommands, MIN_LOAD_MS } from '../src/cli/main.js';
import { strWidth } from '../src/cli/term.js';
import { setLang, tr } from '../src/core/i18n.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const txt = (rows) => rows.map((r) => r.segs.map((s) => s.t).join('')).join('\n');
const width = (r) => (r.indent || 0) + r.segs.reduce((w, s) => w + strWidth(s.t), 0);

test('默认那一屏只有成绩单一页：Enter、空格、点一下、W 都是去网页版，Q 退出，别的键提示怎么用', () => {
  const ctx = { page: 0, total: 1, busy: false, brief: true };
  for (const k of ['enter', 'space', 'click', 'right', 'w']) assert.deepStrictEqual(decide(k, ctx), { type: 'web' }, k);
  for (const k of ['q', 'esc', 'ctrl-c']) assert.deepStrictEqual(decide(k, ctx), { type: 'quit' }, k);
  assert.deepStrictEqual(decide('s', ctx), { type: 'hint', msg: 'brief' });
  assert.deepStrictEqual(decide('enter', { ...ctx, busy: true }), { type: 'skip' }); // 进场动画放着时先跳过
});

test('默认那一屏：底下写着「按 Enter，在浏览器里看完整版」和等价命令、安心话；中英文每一本都塞得进 80×24', () => {
  for (const L of ['zh', 'en']) {
    setLang(L);
    const r = demoReport({ lang: L });
    for (const b of [r.all, ...r.books]) {
      const pages = buildPages(r, b, true);
      assert.strictEqual(pages.length, 1);
      const rows = pageRows(pages, 0, 'minimal', r, b, { fine: true, color: true, bg: '#1e1e1e', cols: 80, rows: 24, brief: true });
      const t = txt(rows);
      assert.ok(t.includes(tr('go.enter')), t);
      assert.ok(t.includes('nianlun web'), t);
      assert.ok(t.includes(tr('go.safe')), t);
      assert.ok(rows.length <= 21, `${L}/${b.id} ${rows.length} 行`);
      for (const row of rows) assert.ok(width(row) <= 76, `${L}/${b.id} 太宽：${width(row)}`);
      const f = footerText({ page: 0 }, 1, 80, false, true);
      const plain = f.parts.map(([k, v]) => k + v).join(' · ');
      assert.ok(plain.startsWith('Enter ' + tr('v.webLine')), plain);
      assert.strictEqual(f.pg, '');
    }
  }
  setLang('zh');
});

test('nianlun story（完整的逐页版）：完整按键说明（含 W 去网页版）只在第一页写一次，别的页只写「回车 下一页」；80 列放得下', () => {
  const r = demoReport({ year: 2026 });
  const pages = buildPages(r, r.all);
  assert.ok(pages.length > 5);
  for (let k = 0; k < pages.length; k++) {
    for (const cols of [80, 60, 50]) {
      const f = footerText({ page: k }, pages.length, cols, false);
      const plain = '  ' + f.parts.map(([a, b]) => a + b).join(' · ');
      if (k === 0) assert.ok(f.parts.some(([key]) => key === 'W'), `第 1 页 ${cols} 列没写 W：${plain}`);
      else assert.strictEqual(plain.trim(), k === pages.length - 1 ? '回车 生成分享图' : '回车 下一页');
      assert.ok(strWidth(plain) + strWidth(f.pg) + 2 <= cols, plain);
    }
  }
  // story 从成绩单开始（原来默认的样子），成绩单上不放出口（底栏有 W）
  const score = txt(pageRows(pages, 0, 'minimal', r, r.all, { fine: true, color: true, cols: 80, rows: 24 }));
  assert.ok(!score.includes(tr('go.enter')));
});

test('不是终端（管道）时一次打完、不等回车，底下写出怎么去网页版', () => {
  const res = spawnSync(process.execPath, [path.join(root, 'bin/nianlun.js'), '--demo', '--lang', 'zh'], { cwd: root, encoding: 'utf8', timeout: 20000, input: '' });
  assert.strictEqual(res.status, 0, res.stderr);
  for (const w of ['完整版在网页版里：运行 nianlun web', '网页版在你自己电脑上打开，数据不上传', 'nianlun story', 'nianlun share']) assert.ok(res.stdout.includes(w), w);
});

test('假终端里：默认那一屏按 Enter 就离开终端界面，打开网页版并一直开着，成绩单和地址留在终端里', async () => {
  const child = spawn(process.execPath, [path.join(root, 'test/helpers/fake-tty.mjs'), '--demo', '--no-open', '--port', '0', '--lang', 'zh'], { cwd: root, env: { ...process.env, COLORTERM: 'truecolor' } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', () => {});
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const t0 = Date.now();
    while (!out.includes('\x1b[?1049h') && Date.now() - t0 < 10000) await sleep(50);
    assert.ok(out.includes('\x1b[?1049h'), '没进终端界面');
    child.stdin.write('\r'); // 跳过进场动画
    await sleep(300);
    child.stdin.write('\r');
    const t1 = Date.now();
    while (!/网页版已在浏览器里打开：http:\/\/127\.0\.0\.1:\d+\//.test(out) && Date.now() - t1 < 8000) await sleep(50);
    const m = /网页版已在浏览器里打开：(http:\/\/127\.0\.0\.1:\d+\/)/.exec(out);
    assert.ok(m, '没打出网页版地址：' + out.slice(-600));
    assert.ok(out.includes('看完回到这里按 Ctrl+C 结束'));
    assert.strictEqual(child.exitCode, null, '服务该一直开着');
    const got = await (await fetch(m[1] + 'api/report?lang=zh')).json();
    assert.ok(got.all && got.books.length);
  } finally {
    child.kill();
  }
});

test('读取进度按字节走：读了多少字节就是多少，跟读完几家无关；勾没出完停在 99%', () => {
  const late = MIN_LOAD_MS * 10;
  assert.strictEqual(barTarget(0.5, 1, late, false), 0.5);
  assert.strictEqual(barTarget(300, 1200, late, false), 0.25);
  assert.strictEqual(barTarget(1, 1, late, false), 0.99);
  assert.strictEqual(barTarget(1, 1, late, true), 1);
  // 开头不会一下子跳满：时间上的缓动只会让它慢，不会超过真实进度
  assert.ok(barTarget(1, 1, 100, true) < 0.05);
  assert.ok(barTarget(0.1, 1, late * 2, true) <= 0.1);
});

test('网页版：还在读的时候 /api/progress 报已读和总字节，读完 /api/report 才回', async () => {
  let finish;
  const pending = new Promise((r) => (finish = r));
  const tap = { found: 3, read: 1288490188, total: 3650722201 };
  const { server, url } = await serve(pending, { port: 0, progress: () => tap });
  try {
    const p1 = await (await fetch(url + 'api/progress')).json();
    assert.deepStrictEqual(p1, { ready: false, found: 3, read: 1288490188, total: 3650722201 });
    let answered = false;
    const rep = fetch(url + 'api/report').then((r) => r.json()).then((j) => ((answered = true), j));
    await new Promise((r) => setTimeout(r, 150));
    assert.strictEqual(answered, false, '没读完不该回报告');
    finish({ year: 2026, books: [], marker: 7 });
    assert.strictEqual((await rep).marker, 7);
    const p2 = await (await fetch(url + 'api/progress')).json();
    assert.strictEqual(p2.ready, true);
    assert.strictEqual(p2.read, p2.total);
  } finally {
    server.close();
  }
});

test('图片进剪贴板：Windows 用自带 PowerShell（窗体剪贴板放图片并读回确认），苹果用 osascript，Linux 用 wl-copy / xclip', () => {
  const [[w, wa]] = imageClipCommands('C:\\x\\a.png', 'win32');
  assert.strictEqual(w, 'powershell.exe');
  assert.ok(wa.includes('-STA'));
  const ps = wa[wa.length - 1];
  assert.ok(ps.includes('System.Windows.Forms') && ps.includes('SetImage') && ps.includes('ContainsImage'), ps);
  assert.ok(!ps.includes('a.png'), '路径走环境变量，不拼进命令');
  const [[m, ma]] = imageClipCommands('/tmp/a b.png', 'darwin');
  assert.strictEqual(m, 'osascript');
  assert.ok(ma.join(' ').includes('PNGf') && ma[ma.length - 1] === '/tmp/a b.png');
  const lx = imageClipCommands('/tmp/a.png', 'linux');
  assert.deepStrictEqual(lx.map((x) => x[0]), ['wl-copy', 'xclip']);
  assert.ok(lx.every(([, a]) => a.includes('image/png')));
});
