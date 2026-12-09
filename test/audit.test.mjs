import test from 'node:test';
import assert from 'node:assert';
import { setLang } from '../src/core/i18n.js';
import { demoReport } from '../src/node/demo.js';
import { auditReport, auditTexts, canon } from '../tools/audit-numbers.mjs';

test('数字自查：终端、每一页、摘要、文字版、两种分享图、网页面板里同一个量写的是同一个数（中英文、每一本）', () => {
  for (const L of ['zh', 'en']) {
    const report = demoReport({ lang: L });
    assert.deepStrictEqual(auditReport(report, L), [], L);
  }
});

test('数字自查真能抓到对不上的：消息差一条、最晚收工比会话结束早、token 总量写错', () => {
  setLang('zh');
  const report = demoReport({ lang: 'zh' });
  const C = canon(report, report.all);
  for (const bad of [`发了 2,091 条消息`, `最晚收工 凌晨 4:59（${C.lateDay}）`, `token 总量 3.5 亿`, `开工天数 285 / ${C.passed} 天`, `折合 ¥2,797`]) {
    assert.ok(auditTexts({ x: bad }, C, 'zh').length > 0, '没抓到：' + bad);
  }
  assert.deepStrictEqual(auditTexts({ x: `发了 ${C.msgs} 条消息 · ${C.sessions} 个会话 · 开工 ${C.days} 天` }, C, 'zh'), []);
  setLang('en');
  const en = demoReport({ lang: 'en' });
  const E = canon(en, en.all);
  assert.ok(auditTexts({ x: '2,092 messages' }, E, 'en').length > 0);
  assert.ok(auditTexts({ x: 'Latest sign-off 4:59 AM' }, E, 'en').length > 0);
  setLang('zh');
});
