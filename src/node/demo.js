// 演示数据：没有任何使用记录的人，也能先看看这份报告长什么样（nianlun --demo）。
// 全部是按固定规则编出来的，不读电脑上的任何东西。
// 同一份演示数据在任何语言、任何时刻、任何时区下生成，统计数字都一模一样：
//   - 年份固定 2026（不跟着今天变），数据截至当年 12 月 5 日；
//   - 时区固定北京时间；随机数只用固定种子；
//   - 话一律先按中文原话统计（字数、令牌、口头禅次数、语气），英文界面最后再把文字换成英文。
import { buildReport } from '../core/report.js';
import { addEvent, newShard } from '../core/shard.js';
import { dayIndex, makeClock } from '../core/time.js';
import { getLang } from '../core/i18n.js';
import { estTokens, normPhrase, textLength } from '../core/text.js';

export const DEMO_YEAR = 2026;

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 4294967296);
}

// 你常说的话：[中文, 英文, 分量]。分量拉开梯度，像真人：「继续」常说但不至于占三成，大多数话只说过几十次
const SAY = [
  ['继续', 'continue', 7],
  ['帮我看看这个报错是怎么回事', 'what is this error about', 9],
  ['不对，我要的不是这个', "that's wrong, not what I asked", 6],
  ['可以了，谢谢', 'looks good, thanks', 5],
  ['为什么会这样', 'why does this happen', 5],
  ['这个函数帮我重构一下，太长了', 'refactor this function, it is way too long', 5],
  ['把首页的标题改大一点', 'make the homepage title bigger', 4],
  ['先别动，我想一下', 'wait, let me think', 3],
  ['太好了，就是这个效果', 'perfect, exactly this', 4],
  ['再试一次', 'try again', 4],
  ['帮我写个脚本，把这个文件夹里的图片都压缩一下', 'write a script to compress every image in this folder', 4],
  ['这段代码是什么意思，给我讲讲', 'explain what this code does', 6],
  ['测试又挂了，快看看', 'tests failing again, take a look', 6],
  ['把刚才的改动提交一下', 'commit what we just changed', 5],
  ['方案不错，按这个做', 'good plan, go with it', 5],
  ['设计稿在这里，照着做一版', 'here is the mockup, build a first version', 4],
  ['这个接口的文档帮我查一下', 'look up the docs for this API', 4],
  ['明天要交了，今晚必须弄完', 'due tomorrow, must finish tonight', 2],
  ['加一个暗色模式的开关', 'add a dark mode toggle', 3],
  ['数据库迁移脚本写一下', 'write the database migration', 3],
  ['这个页面在手机上排版乱了', 'this page breaks on mobile', 3],
  ['给这个模块补几个测试', 'add some tests for this module', 3],
];
const SAY_SUM = SAY.reduce((x, s) => x + s[2], 0);
// 口头禅（句子里反复出现的说法）：[中文, 英文, 每条消息里带上它的机会]。和上面的整句分开编（用另一个随机数），
// 不动字数、令牌、语气这些别的数；中英文界面是同一份天数和次数，只换字
const SAYINGS = [
  ['再改一下', 'tweak it again', 0.1],
  ['先别动', 'wait a sec', 0.06],
  ['差不多了', 'almost there', 0.045],
  ['我想一下', 'let me think', 0.035],
  ['顺便看看', 'one more thing', 0.03],
  ['怎么回事', 'what happened', 0.02],
];
const PROJ_EN = { 小店后台: 'shop-admin', 毕业设计: 'thesis', 个人主页: 'homepage', 记账本: 'budget-app', 爬虫练习: 'scraper', 数据看板: 'dashboard' };

// 每一家：哪几个月在用、多忙、偏爱几点钟、常去哪些项目、用过哪些模型
const PLAN = [
  { id: 'claude', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], busy: [3, 4, 6, 5, 7, 9, 12, 8, 14, 16, 15, 6], hours: [21, 22, 23, 0, 1, 14, 15, 16, 10], rate: 0.72, proj: ['小店后台', '毕业设计', '个人主页', '记账本'], models: [['claude-opus-4-8', 1, 5], ['claude-fable-5', 6, 8], ['claude-opus-5-5', 9, 12]], tools: 9 },
  { id: 'codex', months: [4, 5, 6, 9, 10, 11, 12], busy: [0, 0, 0, 9, 8, 4, 0, 0, 5, 7, 6, 3], hours: [14, 15, 16, 17, 20], rate: 0.5, proj: ['爬虫练习', '数据看板'], models: [['gpt-5.5', 4, 8], ['gpt-5.6-sol', 9, 12]], tools: 7 },
  { id: 'cursor', months: [1, 2, 3, 4, 5, 6], busy: [8, 9, 7, 5, 3, 2, 0, 0, 0, 0, 0, 0], hours: [9, 10, 11, 14, 15], rate: 0.6, proj: ['毕业设计', '个人主页'], models: [['cursor-auto', 1, 6]], tools: 3 },
  { id: 'deepseek', months: [2, 3, 7, 8, 9, 10, 11], busy: [0, 3, 4, 0, 0, 0, 5, 6, 3, 2, 2, 0], hours: [12, 13, 19, 20, 23], rate: 0.35, proj: [], models: [['deepseek-chat', 1, 12]], tools: 0 },
  { id: 'chatgpt', months: [1, 2, 3, 4, 5, 8, 9], busy: [4, 3, 3, 2, 2, 0, 0, 2, 2, 0, 0, 0], hours: [7, 8, 8, 9, 12], rate: 0.3, proj: [], models: [['gpt-5.5', 1, 12]], tools: 0 },
];

const TOOLS = [
  ['Bash', 'run', 0.32],
  ['Read', 'read', 0.24],
  ['Edit', 'edit', 0.2],
  ['Write', 'write', 0.08],
  ['WebSearch', 'web', 0.1],
  ['Agent', 'agent', 0.06],
];
// 改过的文件：[路径, 分量]。和真人一样有一个「钉子户」文件被反复改：每个项目各有一个主文件（名字各不相同），
// 免得文件榜前几名全叫 app.tsx
const MAIN_FILE = { 小店后台: 'src/orders.tsx', 毕业设计: 'model/train.py', 个人主页: 'src/app.tsx', 记账本: 'lib/ledger.ts', 爬虫练习: 'spider.py', 数据看板: 'src/charts.tsx' };
const FILES = [
  ['<main>', 9],
  ['src/pages/home.tsx', 4],
  ['server/api.py', 4],
  ['styles/main.css', 3],
  ['README.md', 2],
  ['docs/笔记.md', 1],
  ['tests/test_api.py', 2],
];
const FILE_SUM = FILES.reduce((x, f) => x + f[1], 0);
// 跑过的命令：[命令, 分量]。git status 远多于后面几名，和真人的命令榜一样头重脚轻
const CMDS = [
  ['git status', 30],
  ['npm run dev', 15],
  ['npm test', 10],
  ['git diff', 8],
  ['git commit -m wip', 6],
  ['pytest', 5],
  ['git log --oneline', 4],
  ['node build.js', 3],
  ['git push', 3],
  ['npm install', 2],
];
const CMD_SUM = CMDS.reduce((x, c) => x + c[1], 0);
const weighted = (list, sum, roll, at = 1) => {
  let acc = 0;
  for (const it of list) {
    acc += it[at];
    if (roll * sum <= acc) return it;
  }
  return list[list.length - 1];
};

// 那一夜说的最后一句（不进上面的随机表，免得打乱别的数）
const NIGHT_SAY = [['我先睡了，测试全跑通再停', 'going to bed, keep going till every test passes']];

// 中文原话 → 英文：短句表（口头禅按归一后的写法查）
const SAY_EN = new Map();
for (const [zh, en] of [...SAY, ...NIGHT_SAY]) {
  SAY_EN.set(zh, en);
  SAY_EN.set(normPhrase(zh), en);
}
const toEn = (s) => SAY_EN.get(s) || s;

// 英文界面：统计好的数一个不动，只把记下来的原话、整句短话、口头禅、会话标题换成英文。
// 分词结果（words）中英文切法不同、数不一样，演示数据里不留。
const SAYINGS_EN = new Map(SAYINGS.map(([zh, en]) => [zh, en]));
function translate(sh) {
  const say = {};
  for (const k in sh.say) say[SAYINGS_EN.get(k) || k] = sh.say[k];
  sh.say = say;
  const swap = (o) => o && o.text && (o.text = toEn(o.text));
  for (const k of ['first', 'firstGood', 'last', 'night', 'nightGood', 'longest']) swap(sh[k]);
  const ph = {};
  for (const k in sh.phrases) ph[toEn(k).toLowerCase()] = (ph[toEn(k).toLowerCase()] || 0) + sh.phrases[k];
  sh.phrases = ph;
  for (const id in sh.sessions) if (sh.sessions[id].title) sh.sessions[id].title = 'Demo session';
}

// 那一夜（「那一夜回放」那一页用）：11 月 18 日晚上赶工，凌晨 1:24 说完最后一句就去睡了，它一个人接着干到 5:51。
// 中间隔几分钟动一次手（读、改、跑测试），间隔都超过 5 分钟，不把最长会话拉长；只跑 npm test，不多 git，称号不变
function nightShift(sh, clock, year, cwd, file) {
  const sid = 'claude-night';
  const at = (d, h, m, s = 0) => Date.UTC(year, 10, d, h - 8, m, s);
  const model = 'claude-opus-5-5';
  const say = (t, text) => addEvent(sh, { k: 'u', t, sid, cwd, text, ulen: textLength(text), utok: estTokens(text), title: '演示会话' }, clock, year);
  const reply = (t, out) => addEvent(sh, { k: 'a', t, sid, cwd, model, out, in: 600, cr: 9000, chars: Math.round(out * 0.9) }, clock, year);
  say(at(18, 23, 12), '明天要交了，今晚必须弄完');
  reply(at(18, 23, 14), 900);
  say(at(19, 0, 38), '继续');
  reply(at(19, 0, 40), 700);
  say(at(19, 1, 24), NIGHT_SAY[0][0]);
  reply(at(19, 1, 25), 400);
  // 1:26 起每隔 7 分钟左右动一次手：读 14 次、改 14 次、跑测试 8 次
  const plan = 'rrerrnererenrerennererenrerennerrene';
  let t = at(19, 1, 26);
  for (const c of plan) {
    const ev = { k: 't', t, sid, cwd, name: c === 'r' ? 'Read' : c === 'e' ? 'Edit' : 'Bash', act: c === 'r' ? 'read' : c === 'e' ? 'edit' : 'run' };
    if (c === 'e') Object.assign(ev, { file, add: 6, del: 2 });
    if (c === 'n') ev.cmd = 'npm test';
    addEvent(sh, ev, clock, year);
    reply(t + 40000, 300);
    t += 7 * 60000 + 10000;
  }
  reply(at(19, 5, 51), 600);
}

export function demoReport({ year, who = '', lang } = {}) {
  year = year || DEMO_YEAR;
  const en = (lang || getLang()) === 'en';
  const projName = (p) => (en ? PROJ_EN[p] || p : p);
  const fileOf = (path, proj) => {
    const f = path === '<main>' ? MAIN_FILE[proj] || 'src/app.tsx' : path;
    return en ? f.replace('笔记', 'notes') : f;
  };
  const zone = 'Asia/Shanghai';
  const clock = makeClock(zone);
  const shards = {};
  // 数据永远截至当年 12 月 5 日，不随今天的日期变
  const end = Date.UTC(year, 11, 5);
  for (const p of PLAN) {
    const rand = rng(year * 97 + p.id.length * 131 + p.id.charCodeAt(0));
    const sh = newShard(p.id);
    // 口头禅单独记（不用 addEvent 从整句里抽出来的那份），另一个随机数，不打乱上面的数
    const rand2 = rng(year * 31 + p.id.length * 17 + p.id.charCodeAt(1));
    const say = {};
    const saySome = (t) => {
      const d = dayIndex(clock.parts(t).key);
      for (const [zh, , chance] of SAYINGS) {
        if (rand2() >= chance) continue;
        const e = say[zh] || (say[zh] = [0]);
        e[0]++;
        if (e[e.length - 1] !== d) e.push(d);
      }
    };
    let sn = 0;
    for (let m = 0; m < 12; m++) {
      const busy = p.busy[m];
      if (!busy) continue;
      const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
      for (let d = 1; d <= days; d++) {
        if (rand() > p.rate * Math.min(1, 0.35 + busy / 12)) continue;
        const sessions = 1 + Math.floor(rand() * Math.max(1, busy / 5));
        for (let s = 0; s < sessions; s++) {
          let h = p.hours[Math.floor(rand() * p.hours.length)];
          if (rand() < 0.04) h = 2 + Math.floor(rand() * 2); // 偶尔熬个大夜
          // 北京时间 h 点 → 世界时
          let t = Date.UTC(year, m, d, h - 8, Math.floor(rand() * 50));
          if (t > end) continue;
          const sid = p.id + '-' + ++sn;
          // 每个季度主要忙一个项目，偶尔串到别的项目上
          const proj = p.proj.length ? p.proj[rand() < 0.7 ? Math.floor(m / 3) % p.proj.length : Math.floor(rand() * p.proj.length)] : '';
          const cwd = proj ? 'D:/work/' + projName(proj) : '';
          const model = (p.models.find((x) => m + 1 >= x[1] && m + 1 <= x[2]) || p.models[0])[0];
          // 偶尔一次长谈：几十个来回、中间不断档，连着干上几个小时
          const marathon = p.tools >= 7 && rand() < 0.012;
          const turns = marathon ? 45 + Math.floor(rand() * 30) : 1 + Math.floor(rand() * (2 + busy / 3));
          for (let k = 0; k < turns; k++) {
            // 一律按中文原话统计（字数、令牌、口头禅、语气都一样），英文界面最后由 translate 换字。
            // 有一成多的时候还贴了一大段报错或需求，字数和令牌照着加上
            const said = weighted(SAY, SAY_SUM, rand(), 2);
            const paste = rand() < 0.14 ? 120 + Math.floor(rand() * rand() * 1600) : 0;
            addEvent(sh, { k: 'u', t, sid, cwd, text: said[0], ulen: textLength(said[0]) + paste, utok: estTokens(said[0]) + Math.round(paste * 0.7), title: '演示会话' }, clock, year);
            saySome(t);
            const replies = 1 + Math.floor(rand() * (p.tools ? 6 : 1));
            for (let r = 0; r < replies; r++) {
              t += 20000 + Math.floor(rand() * 90000);
              const out = 200 + Math.floor(rand() * 1800);
              addEvent(sh, { k: 'a', t, sid, cwd, model, out, in: 800 + Math.floor(rand() * 3000), cr: p.tools ? 20000 + Math.floor(rand() * 60000) : 0, chars: Math.round(out * 0.9) }, clock, year);
              for (let x = 0; x < p.tools && rand() < 0.55; x++) {
                let pick = TOOLS[0];
                let acc = 0;
                const roll = rand();
                for (const tl of TOOLS) {
                  acc += tl[2];
                  if (roll <= acc) {
                    pick = tl;
                    break;
                  }
                }
                const ev = { k: 't', t: t + 1000 * (x + 1), sid, cwd, name: pick[0], act: pick[1] };
                if (pick[1] === 'edit' || pick[1] === 'write') {
                  ev.file = (cwd ? cwd + '/' : '') + fileOf(weighted(FILES, FILE_SUM, rand())[0], proj);
                  ev.add = 3 + Math.floor(rand() * 60);
                  ev.del = Math.floor(rand() * 12);
                }
                if (pick[1] === 'run') ev.cmd = weighted(CMDS, CMD_SUM, rand())[0];
                if (pick[1] === 'agent') ev.sub = false;
                addEvent(sh, ev, clock, year);
              }
            }
            t += marathon ? 40000 + Math.floor(rand() * 150000) : 60000 + Math.floor(rand() * 600000);
          }
        }
      }
    }
    if (p.id === 'claude') nightShift(sh, clock, year, 'D:/work/' + projName('记账本'), 'D:/work/' + projName('记账本') + '/' + fileOf('<main>', '记账本'));
    sh.words = {};
    sh.say = say;
    if (en) translate(sh);
    shards[p.id] = sh;
  }
  const report = buildReport({ year, zone, shards }, { who, now: end + 4 * 3600000, lang });
  report.demo = true;
  report.found = [];
  report.ms = 0;
  report.bytes = 0;
  report.zoneNote = null;
  return report;
}
