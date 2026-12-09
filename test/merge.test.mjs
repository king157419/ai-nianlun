import test from 'node:test';
import assert from 'node:assert';
import { addEvent, newShard } from '../src/core/shard.js';
import { makeClock } from '../src/core/time.js';
import { buildReport } from '../src/core/report.js';
import { BundleError, cleanShard, makeBundle, mergeBundles, parseBundle } from '../src/node/bundle.js';
import { parseArgs } from '../src/cli/main.js';
import { setLang } from '../src/core/i18n.js';
import { panelData } from '../src/core/panel.js';

const clock = makeClock('Asia/Shanghai');
const YEAR = 2026;
const PC = { name: 'PC', id: 'pc1', platform: 'win32' };
const PI = { name: 'raspberrypi', id: 'pi1', platform: 'linux' };

// 一台机器的统计：days 是这台机器开工的日子（3 月几号），每天一个会话、两句话、一次回复、一次改文件
function machine(src, days, { tag = src, cwd = 'D:/work/shop', model = 'gpt-5.5' } = {}) {
  const sh = newShard(src);
  for (const d of days) {
    const sid = tag + '-' + d;
    const t = Date.UTC(YEAR, 2, d, 2, 0);
    addEvent(sh, { k: 'u', sid, t, text: '把首页的标题改大一点', cwd }, clock, YEAR);
    addEvent(sh, { k: 'a', sid, t: t + 60000, model, in: 1000, out: 500, cr: 20000, cw: 0, chars: 400, cwd }, clock, YEAR);
    addEvent(sh, { k: 't', sid, t: t + 90000, name: 'apply_patch', act: 'edit', file: cwd + '/src/app.tsx', add: 10, del: 2, cwd }, clock, YEAR);
    addEvent(sh, { k: 'u', sid, t: t + 120000, text: '可以了，谢谢', cwd }, clock, YEAR);
  }
  return sh;
}
const report = (shards, machines = 1) => buildReport({ year: YEAR, zone: 'Asia/Shanghai', shards }, { now: Date.UTC(YEAR, 11, 5), lang: 'zh', machines });
const viaFile = (b, file) => ({ ...parseBundle(JSON.stringify(b), file), file });

test('导出文件：开头写明来自哪台机器、什么时候、哪个版本；不带说过的话、会话标题和完整路径', () => {
  const sh = machine('codex', [1, 2]);
  addEvent(sh, { k: 's', sid: 'codex-1', t: Date.UTC(YEAR, 2, 1, 2, 1), title: '首页改版' }, clock, YEAR);
  const b = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: sh } }, { version: '0.1.3', now: Date.UTC(YEAR, 11, 5), machine: PI });
  assert.strictEqual(b.kind, 'ai-nianlun-export');
  assert.strictEqual(b.v, 1);
  assert.deepStrictEqual(b.machine, PI);
  assert.strictEqual(b.nianlun, '0.1.3');
  assert.strictEqual(b.createdAt, '2026-12-05T00:00:00.000Z');
  const text = JSON.stringify(b);
  for (const bad of ['把首页的标题', '谢谢', '首页改版', 'D:/work', 'codex-1']) assert.ok(!text.includes(bad), '导出里不该有：' + bad);
  const c = b.shards.codex;
  assert.deepStrictEqual(Object.keys(c.projects), ['shop']);
  assert.deepStrictEqual(Object.keys(c.files), ['shop/app.tsx']);
  assert.ok(Object.keys(c.sessions).every((k) => k.startsWith('h:')));
  assert.strictEqual(c.n.u, 4);
  assert.strictEqual(c.n.out, 1000);
  // 原来的统计没被改动
  assert.ok(sh.sessions['codex-1'] && sh.first.text);
  assert.strictEqual(cleanShard(sh).first, null);
});

test('往返：树莓派导出、电脑上合并，会话、token、折合费用等于两边相加，看得出含 2 台电脑', () => {
  setLang('zh');
  const pi = machine('codex', [3, 4, 5], { tag: 'pi', cwd: '/home/someone/robot' });
  const pcCodex = machine('codex', [10, 11], { tag: 'pc' });
  const pcClaude = machine('claude', [10, 12], { model: 'claude-opus-5-5' });
  const alonePi = report({ codex: JSON.parse(JSON.stringify(pi)) });
  const alonePc = report({ codex: JSON.parse(JSON.stringify(pcCodex)), claude: JSON.parse(JSON.stringify(pcClaude)) });

  const b = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: pi } }, { machine: PI });
  const local = { year: YEAR, zone: 'Asia/Shanghai', shards: { codex: pcCodex, claude: pcClaude } };
  const m = mergeBundles(local, [viaFile(b, 'pi.json')], { machine: PC });
  assert.strictEqual(m.machines, 2);
  const r = report(local.shards, m.machines);
  const S = r.all.stats;
  assert.strictEqual(S.totals.sessions, alonePi.books[0].stats.totals.sessions + alonePc.all.stats.totals.sessions);
  assert.strictEqual(S.totals.tokens, alonePi.books[0].stats.totals.tokens + alonePc.all.stats.totals.tokens);
  assert.ok(Math.abs(S.cost.cny - (alonePi.books[0].stats.cost.cny + alonePc.all.stats.cost.cny)) < 1e-6);
  assert.strictEqual(S.activeDays, 3 + 3);
  assert.strictEqual(r.machines, 2);
  assert.strictEqual(r.all.cards[0].kicker, 'AI 年轮 · ' + YEAR + ' · 含 2 台电脑');
  assert.ok(panelData(r, r.all).sub.endsWith(' · 含 2 台电脑'), panelData(r, r.all).sub);
  assert.ok(!panelData(alonePc, alonePc.all).sub.includes('电脑'));
  // 树莓派上的项目只剩文件夹名，照样进项目榜
  assert.ok(S.projects.some((p) => p.name === 'robot'));
  // 一台电脑时封面只写产品名和年份
  assert.strictEqual(alonePc.all.cards[0].kicker, 'AI 年轮 · ' + YEAR);
});

test('同一个文件合并两次不翻倍；本机自己导出的不再加；同一台机器取最新的那份', () => {
  const b = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: machine('codex', [3, 4], { tag: 'pi' }) } }, { machine: PI, now: Date.UTC(YEAR, 11, 1) });
  const once = { year: YEAR, zone: 'Asia/Shanghai', shards: { claude: machine('claude', [10]) } };
  mergeBundles(once, [viaFile(b, 'a.json')], { machine: PC });
  const twice = { year: YEAR, zone: 'Asia/Shanghai', shards: { claude: machine('claude', [10]) } };
  const m = mergeBundles(twice, [viaFile(b, 'a.json'), viaFile(b, 'a-copy.json')], { machine: PC });
  assert.strictEqual(m.machines, 2);
  assert.deepStrictEqual(m.skipped.map((x) => x.why), ['older']);
  assert.deepStrictEqual(report(twice.shards).all.stats.totals, report(once.shards).all.stats.totals);

  const newer = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: machine('codex', [3, 4, 5], { tag: 'pi' }) } }, { machine: PI, now: Date.UTC(YEAR, 11, 3) });
  const l3 = { year: YEAR, zone: 'Asia/Shanghai', shards: {} };
  mergeBundles(l3, [viaFile(newer, 'new.json'), viaFile(b, 'old.json')], { machine: PC });
  assert.strictEqual(l3.shards.codex.n.u, 6, '用的是新的那份（3 天）');

  const self = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { claude: machine('claude', [10]) } }, { machine: PC });
  const l4 = { year: YEAR, zone: 'Asia/Shanghai', shards: { claude: machine('claude', [10]) } };
  const m4 = mergeBundles(l4, [viaFile(self, 'self.json')], { machine: PC });
  assert.strictEqual(m4.machines, 1);
  assert.strictEqual(m4.skipped[0].why, 'self');
  assert.strictEqual(l4.shards.claude.n.u, 2);
});

test('两台机器同一天都开工：开工天数只算一天；同一个会话两边都有只算一次，大半重复的整家跳过', () => {
  // 3 月 3、4 日两边都开工
  const local = { year: YEAR, zone: 'Asia/Shanghai', shards: { codex: machine('codex', [3, 4], { tag: 'pc' }) } };
  const b = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: machine('codex', [3, 4, 5], { tag: 'pi' }) } }, { machine: PI });
  mergeBundles(local, [viaFile(b, 'pi.json')], { machine: PC });
  const S = report(local.shards).books[0].stats;
  assert.strictEqual(S.activeDays, 3);
  assert.strictEqual(S.totals.sessions, 5);

  // 树莓派那份里有 1 个会话和本机重复（比如拷过记录）：会话只算一次
  const piSh = machine('codex', [6, 7, 8], { tag: 'pi' });
  const pcSh = machine('codex', [6], { tag: 'pi' }); // 同一个会话编号 pi-6
  const l2 = { year: YEAR, zone: 'Asia/Shanghai', shards: { codex: pcSh } };
  mergeBundles(l2, [viaFile(makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: piSh } }, { machine: PI }), 'pi.json')], { machine: PC });
  assert.strictEqual(report(l2.shards).books[0].stats.totals.sessions, 3);

  // 整份都是同一批会话：当成同一份记录，不加
  const l3 = { year: YEAR, zone: 'Asia/Shanghai', shards: { codex: machine('codex', [6, 7, 8], { tag: 'pi' }) } };
  const m3 = mergeBundles(l3, [viaFile(makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: piSh } }, { machine: PI }), 'pi.json')], { machine: PC });
  assert.strictEqual(m3.dupSources.length, 1);
  assert.strictEqual(l3.shards.codex.n.u, 6);
});

test('导出文件的版本不认识、不是导出文件、年份不对、时区不同：直说，不硬读', () => {
  const b = makeBundle({ year: YEAR, zone: 'Asia/Shanghai', shards: { codex: machine('codex', [3]) } }, { machine: PI });
  assert.throws(() => parseBundle(JSON.stringify({ ...b, v: 2 }), 'x.json'), (e) => e instanceof BundleError && e.code === 'version' && e.extra === '2');
  assert.throws(() => parseBundle('{"hello":1}', 'x.json'), (e) => e.code === 'notBundle');
  assert.throws(() => parseBundle('not json', 'x.json'), (e) => e.code === 'notJSON');
  assert.throws(() => parseBundle(JSON.stringify({ kind: 'ai-nianlun-export', v: 1 }), 'x.json'), (e) => e.code === 'broken');
  const l = { year: 2025, zone: 'Asia/Shanghai', shards: {} };
  const m = mergeBundles(l, [viaFile(b, 'x.json')], { machine: PC });
  assert.strictEqual(m.skipped[0].why, 'year');
  assert.strictEqual(m.machines, 1);
  const l2 = { year: YEAR, zone: 'America/New_York', shards: {} };
  const m2 = mergeBundles(l2, [viaFile(b, 'x.json')], { machine: PC });
  assert.deepStrictEqual(m2.zones, [{ name: 'raspberrypi', zone: 'Asia/Shanghai' }]);
});

test('命令行：export 是命令，--merge 后面可以跟好几个文件，也可以写多次', () => {
  assert.strictEqual(parseArgs(['export']).cmd, 'export');
  const o = parseArgs(['--merge', 'a.json', 'b.json', 'web', '--merge', 'c.json']);
  assert.strictEqual(o.cmd, 'web');
  assert.deepStrictEqual(o.merge.map((f) => f.replace(/\\/g, '/').split('/').pop()), ['a.json', 'b.json', 'c.json']);
  assert.throws(() => parseArgs(['--merge']));
  assert.throws(() => parseArgs(['--merge', '--plain']));
});
