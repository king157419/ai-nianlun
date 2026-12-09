// nianlun duizhang（check）：和本机 CC Switch 对账，打成一段能整段复制的纯文字。
// 只出模型名和数字：不带路径、用户名、项目名、会话内容。
import fs from 'node:fs';
import { num } from '../core/fmt.js';
import { PRODUCT, tr } from '../core/i18n.js';
import { BRANDS } from '../core/brands.js';
import { systemZone } from '../core/time.js';
import { ccswitchDB, compare, readCCSwitch, readNianlun, tokOf } from '../node/duizhang.js';
import { hasSqlite } from '../node/sqlite.js';
import { loadUserPrices } from '../node/prices.js';
import { padEnd, padStart } from './term.js';

const MAX_ROWS = 8;
const int = (n) => Math.round(n || 0).toLocaleString('en-US');
const usd = (n) => (n >= 100 ? int(n) : (Math.round((n || 0) * 100) / 100).toFixed(2));
function pctText(x) {
  const v = x * 100;
  if (Math.abs(v) < 0.05) return '0%';
  return (v > 0 ? '+' : '') + (Math.abs(v) >= 10 ? Math.round(v) : v.toFixed(1)) + '%';
}
const big = (r) => Math.abs(r.diff) >= 0.05 && Math.max(tokOf(r.nl), tokOf(r.cc)) >= 1e6;
const nameOf = (id) => (BRANDS[id] && BRANDS[id].name) || id;

// 一张表：每个模型两行（年轮 / CC Switch），最后一列是 CC Switch 那行上「年轮比它多 / 少」的比例
function table(rows, totalRow) {
  const cols = tr('dz.cols');
  const W = [Math.max(14, ...rows.map((r) => r.model.length)), Math.max(4, tr('dz.cc').length), 7, 8, 8, 8, 8, 8, 6];
  const line = (cells) => '  ' + cells.map((c, i) => (i < 2 ? padEnd(c, W[i]) : padStart(c, W[i]))).join('  ');
  const out = [line(cols)];
  const shown = rows.slice(0, MAX_ROWS);
  const pair = (label, r, flag) => {
    const a = r.nl;
    const b = r.cc;
    out.push(line([label, tr('dz.nl'), int(a.n), num(a.in), num(a.out), num(a.cr), num(a.cw), usd(a.usd), '']));
    out.push(line(['', tr('dz.cc'), int(b.n), num(b.in), num(b.out), num(b.cr), num(b.cw), usd(b.usd), pctText(r.diff)]) + (flag ? '  ' + tr('dz.flag') : ''));
  };
  for (const r of shown) pair(r.model, r, big(r));
  if (rows.length > shown.length) out.push('  ' + tr('dz.more', rows.length - shown.length));
  if (totalRow) pair(tr('dz.total'), totalRow, false);
  return out;
}

export function renderCheck(res, { zone }) {
  const P = PRODUCT;
  const out = [tr('dz.title', res.year, zone)];
  if (res.window) out.push(tr('dz.until', new Date(Date.parse(res.window.to) - 86400000).toISOString().slice(5, 10)));
  out.push(tr('dz.legend'), '');
  for (const app of res.apps) {
    out.push('== ' + nameOf(app.id) + ' ==');
    out.push(...table(app.rows, app.rows.length > 1 ? app.total : null));
    out.push('');
    if (res.window) {
      const [from, to] = [res.window.from, res.window.to];
      const last = new Date(Date.parse(to) - 86400000).toISOString().slice(0, 10);
      out.push('  ' + tr('dz.winHead', res.window.days, from.slice(5), last.slice(5)));
      if (app.win.length) {
        out.push(...table(app.win, app.win.length > 1 ? { nl: app.winTotal.nl, cc: app.winTotal.cc, diff: (tokOf(app.winTotal.nl) - tokOf(app.winTotal.cc)) / (tokOf(app.winTotal.cc) || 1) } : null));
        out.push('  ' + (app.winTotal.worst <= 0.01 ? tr('dz.winSame') : tr('dz.winOff', pctText(app.winTotal.worst).replace('+', ''))));
      } else out.push('  ' + tr('dz.winNone'));
    } else out.push('  ' + tr('dz.noWin'));
    out.push('');
    // 原因
    const why = [];
    const ccTok = tokOf(app.total.cc) || 1;
    if (app.gone.tok > ccTok * 0.001) why.push(tr('dz.r.gone', app.gone.days, num(app.gone.tok), app.gone.empty, app.id === 'claude'));
    const ccUsd = app.total.cc.usd;
    if (ccUsd > 0 && Math.abs(app.repriced - ccUsd) / ccUsd > 0.01) why.push(tr('dz.r.price', usd(ccUsd), usd(app.repriced)));
    if (app.unpriced.length) why.push(tr('dz.r.unpriced', app.unpriced.slice(0, 6).join(', ')));
    if (app.cw1h > 0) why.push(tr('dz.r.cw1h', num(app.cw1h)));
    if (tokOf(app.before) > 0) why.push(tr('dz.r.before', res.year, num(tokOf(app.before))));
    if (app.extra.tok > ccTok * 0.001) why.push(tr('dz.r.ccOld', app.extra.days, num(app.extra.tok)));
    if (app.id === 'codex') why.push(tr('dz.r.codexDup'));
    if (!why.length) why.push(tr('dz.r.none'));
    out.push('  ' + tr('dz.why'));
    for (const w of why) out.push('  · ' + w);
    out.push('');
  }
  out.push(tr('dz.foot', P));
  return out.join('\n');
}

// 入口。返回进程退出码
export async function checkMain(o, { home, io, write = (s) => process.stdout.write(s), note = (s) => process.stderr.write(s) } = {}) {
  const file = o.db || ccswitchDB(home);
  if (!fs.existsSync(file)) {
    write('\n  ' + tr('dz.noDB') + '\n  ' + tr('dz.noDBHow', PRODUCT) + '\n\n');
    return 1;
  }
  if (!hasSqlite) {
    write('\n  ' + tr('dz.badDB') + '\n\n');
    return 1;
  }
  const zone = o.zone || systemZone();
  const year = o.year;
  const cc = readCCSwitch(file, { year, zone });
  if (!cc) {
    write('\n  ' + tr('dz.badDB') + '\n\n');
    return 1;
  }
  const nl = await readNianlun({ year, zone, io, window: cc.window, onSource: (id) => note('  ' + tr('dz.reading', nameOf(id)) + '\r') });
  note(' '.repeat(60) + '\r');
  const res = compare(cc, nl, { year, prices: o.prices === false ? null : loadUserPrices(home ? { home } : {}) });
  if (!res.apps.length) {
    write('\n  ' + tr('dz.empty') + '\n\n');
    return 0;
  }
  write('\n' + renderCheck(res, { zone }) + '\n\n');
  return 0;
}
