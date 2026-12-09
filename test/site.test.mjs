import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSite, CMD } from '../tools/build-site.mjs';

test('在线演示站：中英两页都在、是演示数据、带命令，没有本机路径、本机地址和不许出现的词', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-site-'));
  try {
    buildSite(out);
    for (const f of ['index.html', 'en/index.html', '.nojekyll', 'fonts/serif.woff2', 'fonts/sans.woff2', 'fonts/mono.woff2', 'share-zh.png', 'share-en.png']) assert.ok(fs.existsSync(path.join(out, f)), f);
    const zh = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const en = fs.readFileSync(path.join(out, 'en/index.html'), 'utf8');
    assert.ok(zh.includes('<html lang="zh-CN">') && zh.includes('文件钉子户') && zh.includes('这是演示数据'));
    assert.ok(en.includes('<html lang="en">') && en.includes('One-File Wonder') && en.includes('Demo data'));
    for (const [name, html] of [['zh', zh], ['en', en]]) {
      assert.ok(html.includes(CMD), name + ' 带命令');
      assert.ok(html.includes('"year":2026'), name + ' 年份固定 2026');
      assert.ok(!/C:\\Users|D:\\/i.test(html), name + ' 没有本机路径');
      assert.ok(!/https?:\/\/(127\.0\.0\.1|localhost)/i.test(html), name + ' 没有本机地址');
      assert.ok(!/门槛|threshold|the bar\b/i.test(html), name + ' 没有不许出现的词');
      assert.ok(!html.includes('data:font/woff2'), name + ' 字体走站里的文件，不内嵌');
      // 外部地址只许是仓库、站点自己（分享卡片要绝对地址）和 SVG 的命名空间
      const ext = (html.match(/https?:\/\/[^\s"'`)<>\\]+/g) || []).filter((u) => !/^https:\/\/(github\.com\/king157419\/ai-nianlun|king157419\.github\.io\/ai-nianlun\/)/.test(u) && !u.startsWith('http://www.w3.org/'));
      assert.deepStrictEqual([...new Set(ext)].filter((u) => u !== 'https://github.com/'), [], name + ' 没有别的外部地址');
    }
    assert.ok(zh.includes("url('fonts/serif.woff2')") && en.includes("url('../fonts/serif.woff2')"), '字体用相对地址，子路径下也能用');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
