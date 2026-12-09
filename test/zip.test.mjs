import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isZip, listZip, readEntry, readEntryHead, streamEntry } from '../src/node/zip.js';
import { makeZip } from './fixtures/chatgpt/zipwrite.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-zip-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// 2.5 MB 的可压缩文本，流式解压时一定会分成好几块
const big = Array.from({ length: 60000 }, (_, i) => `第${i}行 {"x":[${i}]} "引号\\"转义"`).join('\n');
const entries = [
  { name: 'a.txt', data: 'hello' },
  { name: '目录/中文名.json', data: '[{"k":"值"}]' },
  { name: 'stored.bin', data: Buffer.from([0, 1, 2, 3, 250]), method: 0 },
  { name: 'big.txt', data: big },
  { name: 'empty.txt', data: '' },
];

function write(name, opts) {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, makeZip(entries, opts));
  return p;
}

for (const [label, opts] of [
  ['普通', {}],
  ['数据描述符', { descriptor: true }],
  ['zip64 + 数据描述符', { zip64: true, descriptor: true }],
]) {
  test(`zip：${label}`, async () => {
    const p = write(label.replace(/\W/g, '_') + '.zip', opts);
    assert.ok(isZip(p));
    const list = listZip(p);
    assert.deepStrictEqual(list.map((e) => e.name), entries.map((e) => e.name));
    for (const [i, e] of entries.entries()) {
      const want = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
      assert.strictEqual(list[i].usize, want.length);
      assert.ok(readEntry(p, list[i]).equals(want), e.name);
      const parts = [];
      assert.strictEqual(await streamEntry(p, list[i], (b) => parts.push(b)), true);
      assert.ok(Buffer.concat(parts).equals(want), '流式 ' + e.name);
    }
    const bigEnt = list.find((e) => e.name === 'big.txt');
    const head = readEntryHead(p, bigEnt, 1000);
    assert.strictEqual(head, Buffer.from(big).subarray(0, 1000).toString('utf8'));
    // 超过上限不读
    assert.strictEqual(readEntry(p, bigEnt, 100), null);
  });
}

test('zip：不是 zip、截断、不存在都安静返回', async () => {
  const notZip = path.join(tmp, 'plain.json');
  fs.writeFileSync(notZip, '[1,2,3]');
  assert.strictEqual(isZip(notZip), false);
  assert.strictEqual(listZip(notZip), null);
  assert.strictEqual(listZip(path.join(tmp, '没有这个文件.zip')), null);
  const good = makeZip(entries);
  const cut = path.join(tmp, 'cut.zip');
  fs.writeFileSync(cut, good.subarray(0, good.length - 30)); // 尾记录被截掉
  assert.strictEqual(listZip(cut), null);
  // 中央目录完好、数据坏了：读条目返回 null / false，不抛错
  const broken = Buffer.from(good);
  const list = listZip(write('ok.zip', {}));
  const e = list.find((x) => x.name === 'big.txt');
  broken.fill(0x41, e.lho + 40, e.lho + 400);
  const bp = path.join(tmp, 'broken.zip');
  fs.writeFileSync(bp, broken);
  const be = listZip(bp).find((x) => x.name === 'big.txt');
  assert.strictEqual(readEntry(bp, be), null);
  assert.strictEqual(await streamEntry(bp, be, () => {}), false);
  assert.strictEqual(await streamEntry(bp, { ...be, flags: 1 }, () => {}), false); // 加密条目
  assert.strictEqual(await streamEntry(bp, { ...be, method: 12 }, () => {}), false); // bzip2 不支持
});
