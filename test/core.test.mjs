import test from 'node:test';
import assert from 'node:assert';
import { costOf, priceOf, USD_CNY, yuan } from '../src/core/price.js';
import { isGoodQuote } from '../src/core/text.js';
import { demoReport } from '../src/node/demo.js';

test('价格：按模型名认家族，缓存读写按各自折扣', () => {
  const { i, o, cr, cw } = priceOf('claude-opus-4-8');
  assert.deepStrictEqual({ i, o, cr, cw }, { i: 5, o: 25, cr: 0.5, cw: 6.25 });
  assert.strictEqual(priceOf('claude-opus-5-5').cr, 0.2); // 5.5 的缓存读是 0.05 倍
  assert.strictEqual(priceOf('claude-opus-4-20250514').i, 15); // 日期后缀不能当成版本号
  assert.strictEqual(priceOf('gpt-5-2025-08-07').i, 1.25);
  assert.strictEqual(priceOf('gpt-5.6-sol').cw, 6.25);
  assert.strictEqual(priceOf('gpt-5.5').cw, 0); // CC Switch：5.6 之前的 GPT 写缓存不收钱
  assert.strictEqual(priceOf('anthropic/claude-sonnet-4.6').o, 15);
  assert.strictEqual(priceOf('cursor-auto'), null);
  const c = costOf([
    { name: 'claude-opus-4-8', in: 1e6, out: 1e6, cr: 1e6, cw: 1e6 },
    { name: '谁也不认识', in: 5e5, out: 0, cr: 0, cw: 0 },
  ]);
  assert.strictEqual(c.usd, 5 + 25 + 0.5 + 6.25);
  assert.strictEqual(c.cny, c.usd * USD_CNY);
  assert.strictEqual(c.unknown, 1);
  assert.strictEqual(c.unknownTokens, 5e5);
  assert.deepStrictEqual(yuan(12345), { value: '1.2 万', unit: '元' });
  assert.deepStrictEqual(yuan(2218.4), { value: '2,218', unit: '元' });
});

test('引文：太短的、纯致谢确认的、命令都不算像样的话', () => {
  for (const s of ['继续', '可以了，谢谢', '好的好的，继续吧', 'ok', '/init', '再试一次']) assert.strictEqual(isGoodQuote(s), false, s);
  for (const s of ['帮我看看这个报错是怎么回事', '这个函数帮我重构一下', 'fix the login bug on mobile please']) assert.strictEqual(isGoodQuote(s), true, s);
});

