// 开发用：只跑某一家的读取器，打印统计摘要。
// 用法：node tools/try-source.mjs <读取器 id> [--zone Asia/Shanghai] [--year 2026] [--path 额外文件或目录]
import { scan } from '../src/node/scan.js';

process.removeAllListeners('warning');
const args = process.argv.slice(2);
const id = args[0];
const opt = (name, d) => {
  const i = args.indexOf('--' + name);
  return i === -1 ? d : args[i + 1];
};
const extra = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--path') extra.push(args[i + 1]);
const r = await scan({ year: +opt('year', 2026), zone: opt('zone', 'Asia/Shanghai'), only: id ? [id] : null, cache: false, extra });
if (r.errors.length) console.log('子进程报错：', r.errors.slice(0, 3));
console.log('找到：', JSON.stringify(r.found));
const top = (m, n = 10, f = (v) => v) => Object.entries(m).sort((a, b) => f(b[1]) - f(a[1])).slice(0, n).map(([k, v]) => k + ':' + f(v)).join('  ');
for (const [sid, s] of Object.entries(r.shards)) {
  const ses = Object.values(s.sessions);
  console.log('\n== ' + sid);
  console.log('计数', JSON.stringify(s.n));
  console.log('会话', ses.length, '其中有人说话的', ses.filter((x) => x.u > 0).length, '活跃天数', Object.keys(s.days).length, '项目数', Object.keys(s.projects).length);
  console.log('最早', s.ever.t0 ? new Date(s.ever.t0).toISOString() : '-', '最晚', s.ever.t1 ? new Date(s.ever.t1).toISOString() : '-', '各年', JSON.stringify(s.years));
  console.log('模型', top(s.models, 10, (v) => v.a));
  console.log('动手', top(s.tools, 12));
  console.log('文件类型', top(s.exts, 10, (v) => v.n));
  console.log('命令', top(s.cmds, 10));
  console.log('项目', top(s.projects, 8, (v) => v.u));
  console.log('短句', top(s.phrases, 12));
  console.log('常用词', top(s.words, 25));
  console.log('语气', JSON.stringify(s.mood));
  console.log('几点', s.hours.join(','));
  console.log('第一句', JSON.stringify(s.first), '\n最晚一次', JSON.stringify(s.night), '\n最长一句', JSON.stringify(s.longest && { ...s.longest, text: s.longest.text.slice(0, 30) }));
  console.log('备注', JSON.stringify(s.notes), '文件', JSON.stringify(s.meta));
}
console.log('\n用时', r.ms, '毫秒');
