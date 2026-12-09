// 只看「人亲手打的话」：口头禅、常用词、语气。全部在本机算。

const STOP = new Set(
  (
    '一个 这个 那个 什么 怎么 可以 我们 你们 他们 然后 就是 还是 没有 不是 如果 因为 所以 但是 现在 一下 的话 时候 需要 ' +
    '进行 以及 或者 这样 那样 已经 应该 可能 这些 那些 自己 知道 觉得 出来 起来 里面 上面 下面 之后 之前 为什么 是不是 ' +
    '能不能 有没有 还有 一些 这里 那里 不要 不用 不能 不会 而且 只是 只有 其实 比如 例如 直接 一样 这种 那种 一直 一定 ' +
    '还要 不过 并且 通过 使用 可能 关于 对于 其他 其它 所有 每个 多少 怎样 如何 是否 一起 时间 东西 问题 情况 方式 内容 ' +
    '目前 之类 是的 好的 这么 那么 非常 比较 特别 真的 一点 有点 所以 以后 的时候 一次 两个 一种 来说 看看 看到 感觉 ' +
    '我的 你的 它的 给我 帮我 告诉 希望 想要 需要 要求 是个 都是 也是 就行 即可 这边 那边 很多 更多 最后 首先 另外 ' +
    '能够 好像 里边 刚刚 几个 意思 部分 地方 理解 开始 完成 实现 执行 参考 生成 以下 如下 上述 当前 相关 具体 主要 ' +
    '不同 可是 似乎 大概 或许 只要 只能 才能 不然 否则 于是 那就 这就 然而 同时 此外 因此 仍然 依然 总之 毕竟 ' +
    '看下 怎么办 怎么样 什么样 为何 哪些 哪个 哪里 多久 几次 每次 这次 上次 下次 第一 第二 第三 今天 明天 昨天 你好'
  ).split(/\s+/)
);

const STOP_EN = new Set(
  (
    'the and for that this with you not are but have was can all will your from they what there been one would about which ' +
    'their when make like just into than then them some could other also more these its only over such how any our out use ' +
    'has had did does don doesn should where who why let get got see now new way may here too very still it is in to of on ' +
    'at be as or if an by we do no so up my me he she his her him were being after before because through each please thanks ' +
    'thank need want pasted text image file files code line lines true false null undefined none http https www com src img png jpg json html ' +
    'css const var function return import export class def self print user system assistant message content type name id'
  ).split(/\s+/)
);

const EDGE = /^[的了是在和就都也还又很把被让给对向从到着过吗呢吧啊呀哦嗯这那我你他她它们个些]|[的了着过吗呢吧啊呀们个些是]$/;

let segmenter = null;
try {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
} catch {
  segmenter = null;
}

const HAN = /[一-鿿]/;
const MOODS = {
  thanks: /谢谢|感谢|辛苦了|多谢|thank|thx/i,
  praise: /太棒|厉害|完美|不错|很好|漂亮|牛[啊的逼]|真行|可以的|nice|great|awesome|perfect|well done/i,
  sorry: /抱歉|对不起|不好意思|sorry/i,
  please: /麻烦|拜托|(^|[\s，。！？,.!?])请(?!求)|please/i,
  redo: /不对|不是这样|错了|重来|重新|还是不行|又错|不行啊|没用|没有生效|wrong|not what|doesn'?t work|still not/i,
  curse: /卧槽|我靠|妈的|垃圾|傻[逼比叉]|智障|什么鬼|离谱|无语|fuck|shit|wtf|damn/i,
  hurry: /快点|赶紧|马上|立刻|尽快|来不及|asap|hurry/i,
  why: /为什么|为啥|怎么回事|why/i,
  // 「算了，我自己来」：「算了」要在句首或标点后面（「计算了」「打算了」不算）
  giveup: /(^|[\s，。！？、,.!?…])算了|我自己来|我自己改|别改了|不用改了|never ?mind|forget it|i'?ll do it myself/i,
  help: /帮我|帮忙|help me/i,
};
// 整句只有「继续」这类催它接着干的话
const CONT = /^(继续|接着|继续吧|接着来|接着做|继续做|继续干|继续执行|go on|continue|keep going|go ahead|carry on)$/i;
export const MOOD_KEYS = Object.keys(MOODS);
// 是不是「继续」这类催它接着干的整句（和语气里的 cont 同一个口径）
export const isContPhrase = (s) => CONT.test(normPhrase(String(s || '')));

// 短句归一：去掉首尾标点和空白，小写
export function normPhrase(s) {
  return s
    .trim()
    .toLowerCase()
    .replace(/^[\s"'“”‘’「」.,!?，。！？、~～…]+|[\s"'“”‘’「」.,!?，。！？、~～…]+$/g, '');
}

export function textLength(s) {
  // 一个汉字算一个字，一串英文数字算一个词
  let n = 0;
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x2e80) {
      n++;
      inWord = false;
    } else if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      if (!inWord) n++;
      inWord = true;
    } else {
      inWord = false;
    }
  }
  return n;
}

// 一句话里「自然语言」部分的汉字数和英文词数（中英夹心饼用）。贴进来的代码、日志会把英文比例拉高，所以先剔掉：
//   - 只看前 1500 个字符（更长的多半是贴进来的材料，和口头禅同一个口径）；
//   - 去掉 ``` 代码块、`行内代码`、网址、[Pasted text] 这类标记、Windows / Unix 路径；
//   - 没有汉字、却带两个以上 {}();=<>$[] 符号，或者行首缩进的行，当代码或日志整行跳过；
//   - 剩下的按空白切开：超过 24 个字符的无空格长串（哈希、长标识符、压缩过的代码）不算；
//     英文词只认纯字母的（foo_bar、v1.2、index.js、camel123 这类不算），汉字一个算一个。
const CODEISH = /[{}();=<>$[\]]/g;
export function naturalMix(text) {
  let s = String(text || '');
  if (s.length > 1500) s = s.slice(0, 1500);
  s = s
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\[(Pasted text|Image|粘贴)[^\]]*\]/gi, ' ')
    .replace(/[A-Za-z]:[\\/]\S*|(?:^|\s)~?\.{0,2}\/[\w./-]+/g, ' ');
  let han = 0;
  let lat = 0;
  for (const line of s.split('\n')) {
    const hasHan = HAN.test(line);
    if (!hasHan && (/^(\t| {2,})\S/.test(line) || (line.match(CODEISH) || []).length >= 2)) continue;
    for (const tok of line.split(/\s+/)) {
      if (!tok || tok.length > 24) continue;
      for (const ch of tok) if (HAN.test(ch)) han++;
      // 词两头的标点去掉再看：「hello,」「(test)」都算一个词
      const w = tok.replace(/[一-鿿]+/g, ' ').trim().split(/\s+/);
      for (const x of w) if (/^[A-Za-z]+(['’][A-Za-z]+)?$/.test(x.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')) && /[A-Za-z]/.test(x) && !/[_\d]|[A-Za-z]\.[A-Za-z]/.test(x)) lat++;
    }
  }
  return { han, lat };
}

// 按文字估算令牌数（只是估算，界面上都写「约」）。
// 依据：OpenAI 的说法是英文约 4 个字符 1 个令牌；中文在 Claude 和 GPT 的分词器里大致一个字 1 个令牌上下
// （Claude 偏多一点，GPT-4o 以后偏少一点），这里取 1。空白不算。
export function estTokens(s) {
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      i++; // 表情等四字节字符：按 1 个令牌算
      cjk++;
    } else if (c >= 0x2e80) cjk++;
    else if (c > 32) other++;
  }
  return cjk + other / 4;
}

// 把一句话的分析结果累加进 acc：{ words, phrases, mood }
export function analyze(text, acc) {
  if (!text) return;
  for (const k of MOOD_KEYS) if (MOODS[k].test(text)) acc.mood[k] = (acc.mood[k] || 0) + 1;
  if (/[?？]\s*$/.test(text)) acc.mood.ask = (acc.mood.ask || 0) + 1;
  if (text.length <= 20 && CONT.test(normPhrase(text))) acc.mood.cont = (acc.mood.cont || 0) + 1;

  const trimmed = text.trim();
  if (trimmed.length <= 14 && !trimmed.includes('\n')) {
    const p = normPhrase(trimmed);
    // 注意不能用 \W 判断「全是符号」：汉字也算 \W，会把所有中文短句都挡掉
    if (p && p.length <= 12 && !/^[\d\s_\p{P}\p{S}]+$/u.test(p) && !/^[/\\]/.test(p)) acc.phrases[p] = (acc.phrases[p] || 0) + 1;
  }

  // 只取前 1500 个字符做分词：长段落多半是贴进来的材料，不是口头禅
  let sample = text.length > 1500 ? text.slice(0, 1500) : text;
  // 去掉代码块、路径、网址，这些不是「说的话」
  sample = sample
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\[(Pasted text|Image|粘贴)[^\]]*\]/gi, ' ')
    .replace(/[A-Za-z]:[\\/]\S+|(?:\.{0,2}\/)[\w./-]+/g, ' ');
  const seen = new Set();
  if (segmenter && HAN.test(sample)) {
    for (const seg of segmenter.segment(sample)) {
      if (!seg.isWordLike) continue;
      const w = seg.segment;
      if (HAN.test(w)) {
        if (w.length < 2 || w.length > 6 || STOP.has(w)) continue;
        if (w.length === 2 && EDGE.test(w)) continue; // 「说的」「的是」这类半截词
        seen.add(w);
      } else {
        addLatin(w, seen);
      }
    }
  } else {
    for (const w of sample.split(/[^A-Za-z一-鿿]+/)) {
      if (!w) continue;
      if (HAN.test(w)) {
        // 没有分词器时退回到两字切片
        for (let i = 0; i + 2 <= w.length && i < 60; i++) {
          const g = w.slice(i, i + 2);
          if (!STOP.has(g)) seen.add(g);
        }
      } else addLatin(w, seen);
    }
  }
  // 同一句里一个词只记一次：统计的是「多少句话提到它」
  for (const w of seen) acc.words[w] = (acc.words[w] || 0) + 1;
}

function addLatin(w, seen) {
  if (w.length < 3 || w.length > 20 || !/^[A-Za-z][A-Za-z+#.-]*$/.test(w)) return;
  const lw = w.toLowerCase();
  if (STOP_EN.has(lw)) return;
  seen.add(lw);
}

// 「像样的一句话」：拿来当引文用（第一句话、深夜那句）。
// 6 个字以内的、只有致谢/确认/指令词的（可以了、谢谢、好的、继续……）、斜杠命令，都不算。
const FILLER_HAN = /可以了|可以|谢谢你?|感谢|多谢|辛苦了|好的|好吧|好嘞|好|行吧|行|嗯+|哦+|噢|收到|明白|没问题|是的|对的|对|继续吧?|接着来?|开始吧?|开始|执行|确认|同意|提交|就这样|按这个来|按这个做|[了吧啊呀呢啦哈嘛]/g;
const FILLER_EN = /\b(go on|continue|okay|ok|yes|yep|sure|thanks?|thank you|thx|lgtm|done|next|y|n|please|pls)\b/gi;
export function isGoodQuote(text) {
  const s = String(text || '').trim();
  if (!s || /^[/!$>]/.test(s) || /^\[(Image|Pasted|粘贴)/i.test(s)) return false;
  if (textLength(s) < 6) return false;
  const rest = s.replace(/[\p{P}\p{S}\d]+/gu, ' ').replace(FILLER_EN, ' ').replace(FILLER_HAN, '');
  return textLength(rest) >= 4;
}

// 表太大时只留前 keep 个，省内存
export function pruneCounts(map, keep) {
  const keys = Object.keys(map);
  if (keys.length <= keep * 2) return map;
  keys.sort((a, b) => map[b] - map[a]);
  const out = {};
  for (let i = 0; i < keep && i < keys.length; i++) out[keys[i]] = map[keys[i]];
  return out;
}

export function topN(map, n, minCount = 1) {
  return Object.keys(map)
    .filter((k) => map[k] >= minCount)
    .sort((a, b) => map[b] - map[a] || (a < b ? -1 : 1))
    .slice(0, n)
    .map((k) => [k, map[k]]);
}

// ---------- 口头禅（0.1.10 起）：你在句子里反复出现的说法 ----------
// 从你自己发的话里抽连续片段：汉字 3–6 个字、英文 2–3 个词（不分大小写）；一条消息里同一个片段只算一次。
// 先去掉代码块、行内代码、网址、路径、文件名、命令、尖括号标签和贴进来的大段日志（和中英夹心饼同一套剥法），只看人话。
// 虚词、技术和项目里的词、催它接着干的「继续」、致谢「谢谢」（这两样片尾、称号另有专门的数）都不算。
// 抽出来的只是片段本身（不存原句），排名看「出现在多少天里」，见 stats.js 的 sayingsOf。
const SAY_STOP_ZH = new Set(
  (
    '这个 那个 一个 一下 我们 你们 他们 她们 它们 咱们 大家 什么 怎么 怎样 为什么 为啥 然后 因为 所以 如果 的话 但是 可是 不过 就是 还是 或者 而且 并且 ' +
    '没有 不是 可以 可能 应该 现在 这样 那样 这么 那么 已经 这些 那些 自己 知道 出来 起来 里面 上面 下面 后面 前面 之后 之前 以后 以前 一些 一点 有点 ' +
    '这里 那里 这边 那边 还有 只是 只有 其实 比如 例如 一样 这种 那种 一直 一定 时候 东西 问题 情况 方式 内容 是不是 有没有 能不能 要不要 会不会 ' +
    '非常 比较 特别 真的 是的 好的 对的 你好 您好 谢谢 感谢 多谢 辛苦 继续 接着 我的 你的 他的 它的 我是 你是 是个 一种 一次 两个 几个 每个 ' +
    '我要 你要 你能 你可以 我觉得 觉得 感觉 需要 希望 想要 要求 帮我 给我 告诉 请你 麻烦 看到 看看 来说 那就 这就 就行 即可 ' +
    '首先 其次 最后 另外 同时 此外 因此 然而 于是 总之 毕竟 目前 当前 之类 等等 以及 关于 对于 通过 根据 按照 进行 使用 所有 全部 其他 其它 ' +
    '今天 明天 昨天 刚才 刚刚 马上 一会 哪个 哪些 哪里 多少 如何 是否 为何 怎么办 怎么样 什么样 意思 部分 地方 方面 很多 更多 一起 只要 只能 才能 ' +
    '的时候 一下子 好吧 好了 行吧 可以了 没问题 明白 收到 嗯嗯 哈哈 哈哈哈 直接 能够 开始 完成 好像 然后再 还要 还得 一般 尽量 一遍'
  ).split(/\s+/)
);
// 技术和项目里的词：片段里带了就当分隔符切开（「改一下代码」只剩「改一下」）
const SAY_TECH_ZH = (
  '文件夹 文件 项目 代码 函数 接口 报错 错误 页面 组件 数据库 数据 模型 配置 目录 测试 部署 脚本 命令行 命令 终端 网页 网站 按钮 字体 版本 提交 仓库 分支 ' +
  '变量 参数 路径 日志 服务器 服务 端口 前端 后端 样式 图片 截图 视频 文档 字段 类型 对象 数组 字符串 插件 依赖 安装 运行 编译 构建 调试 修复 功能 模块 ' +
  '框架 工具 浏览器 窗口 链接 网址 用户 界面 布局 颜色 格式 输出 输入 代理 模板 技能 任务 流程 规则 表格 列表 图标 动画 打包 发布 上传 下载 缓存 内存 ' +
  '进程 线程 系统 环境 设置 权限 账号 密码 密钥 令牌 程序 软件 应用 电脑 手机 服务端 客户端 算法 逻辑 结构 字幕 素材 渲染 编码 解码 源码 注释 依赖包 ' +
  '子代理 模块化 提示词 上下文 会话 消息 记录 报告 图表 坐标 屏幕 网络 请求 响应 返回 调用 实现 生成 执行 读取 写入 保存 删除 修改 更新 检查 分析 优化 ' +
  '解决方案 方案 可视化 智能体 操作 工作区 额度 点击 重启 加载 开源 小程序 公众号 树莓派 云端 本地 线上 后台 首页 主页 文案 帖子 简历 服务号 机器人 大模型 模型库 显卡 硬盘 磁盘 内核 驱动 快捷键 镜像 容器 虚拟机 主机'
)
  .split(/\s+/)
  .sort((a, b) => b.length - a.length);
const TECH_ZH_RE = new RegExp(SAY_TECH_ZH.join('|'), 'g');
// 片段两头不能是这些字（「的话题」「说一下这」这种半截）
const SAY_HEAD_BAD = /^[的了着过吗呢吧啊呀哦嗯么们个地得之其和与及或而是]/;
const SAY_TAIL_BAD = /[这那把被给对向从在和与跟及或而地得个些每各该某本此其的我你他她它们是有要两几一小]$/;
// 单个字的虚词：片段整个由停用词和这些字拼成（「我们的」「这个是」「是一个」）就不算
const SAY_FUNC_CH = '的了是我你他她它这那个一不就都也还在有和吗呢吧啊呀么们着过把被给对向从到很要会能用该做先';
const SAY_STOP_EN = new Set(
  (
    'the and for that this with you not are but have was can all will your from they what there been one would about which their when make like just into than ' +
    'then them some could other also more these its only over such how any our out use has had did does don doesn should where who why let get got see now new way ' +
    'may here too very still it is in to of on at be as or if an by we do no so up my me he she his her him were being after before because through each please ' +
    'thanks thank thx need want okay ok yes yeah yep sure i am im i\'m it\'s that\'s don\'t can\'t i\'ll let\'s you\'re isn\'t didn\'t won\'t what\'s there\'s hi hello hey ' +
    'continue go on keep going ahead carry pls something anything everything thing things lot much many really actually maybe again just also well good great nice'
  ).split(/\s+/)
);
const SAY_TECH_EN = new Set(
  (
    'file files code coding bug bugs function functions api apis error errors page pages component components data model models config configs test tests testing ' +
    'deploy deployment script scripts command commands terminal server servers port database db frontend backend css html js javascript ts typescript json yaml ' +
    'python node npm npx pnpm yarn git github commit commits branch branches repo repository push pull merge build builds install package packages version versions ' +
    'folder folders directory path paths log logs output input button buttons font fonts image images screenshot screenshots video videos doc docs readme app apps ' +
    'web website site url urls link links browser window user users ui ux layout color colors format template templates skill skills agent agents subagent subagents ' +
    'task tasks prompt prompts token tokens claude codex gemini gpt ai llm cursor vercel react vue next class classes method methods variable variables type types ' +
    'string strings array arrays object objects issue issues feature features project projects style styles text line lines column columns row rows table tables ' +
    'tab tabs field fields form forms docker linux windows mac pr mcp cli sdk dev prod main master src lib bin md png jpg svg pdf exe dll env debug pasted ' +
    'opus sonnet haiku fable anthropic openai deepseek kimi qwen llama ollama rag ppt key keys pi raspberry wsl powershell bash shell vscode ide cuda gpu cpu ' +
    'implement implementation update fix fixed refactor run running script check review add remove delete create open close save load read write edit change'
  ).split(/\s+/)
);
const SAY_SOLO_EN = new Set('actually basically literally honestly seriously obviously definitely totally exactly anyway alright hmm hmmm wait interesting weird awesome perfect cool'.split(' '));
const SAY_EDGE_EN = new Set('the a an of to in on at for with and or but as by from than is are was were be been'.split(' '));
const SAY_TAIL_EN = new Set([...SAY_EDGE_EN, 'my', 'your', 'our', 'their', 'this', 'that', 'i', 'we', 'you', 'he', 'she', 'they', 'its']);
const SAY_HEADX_EN = new Set(['me', 'it', 'them', 'him', 'her', 'us', 'its']);
// 几个词全是这些（代词、冠词、助动词……）的短语不算：「it is」「you can」
const SAY_FUNC_EN = new Set(
  'i me my you your it its we us our they them their he him his she her the a an to of in on at for with and or but so is are was were be been do does did this that these those there here not no just can will would should could have has had if then as by from up out all what how why when'.split(' ')
);
const SAY_MAX_HAN = 400; // 一条消息最多看前 400 个汉字（再长多半是贴进来的材料）

function allStopZh(s) {
  // 能不能整个拆成「停用词 + 虚词单字」：能就不算
  const ok = [true];
  for (let i = 0; i < s.length; i++) {
    if (!ok[i]) continue;
    if (SAY_FUNC_CH.includes(s[i])) ok[i + 1] = true;
    for (let j = 2; j <= 4 && i + j <= s.length; j++) if (SAY_STOP_ZH.has(s.slice(i, i + j))) ok[i + j] = true;
  }
  return !!ok[s.length];
}

// 一个片段能不能当口头禅（生成时、合并后排名时都用这一条）
export function sayingOK(s) {
  if (!s) return false;
  if (HAN.test(s)) {
    if (s.length < 3 || s.length > 6 || /[^一-鿿]/.test(s)) return false;
    if (SAY_HEAD_BAD.test(s) || SAY_TAIL_BAD.test(s)) return false;
    TECH_ZH_RE.lastIndex = 0;
    if (TECH_ZH_RE.test(s)) return false;
    return !allStopZh(s);
  }
  const w = s.split(' ');
  if (w.length > 3 || w.some((x) => !/^[a-z]+(?:'[a-z]+)?$/.test(x) || SAY_TECH_EN.has(x))) return false;
  // 单个英文词是用词习惯，不是说法；只有这几个口头上的词单独算（actually、basically……）
  if (w.length === 1) return SAY_SOLO_EN.has(w[0]);
  if (SAY_EDGE_EN.has(w[0]) || SAY_HEADX_EN.has(w[0]) || SAY_TAIL_EN.has(w[w.length - 1])) return false;
  if (w.every((x) => SAY_FUNC_EN.has(x))) return false;
  if (w.some((x) => /^(continue|thanks|thank|thx|hello|hi|hey)$/.test(x))) return false;
  return !CONT.test(s);
}

// 一句话里的人话部分（一行一段）：去掉代码、网址、路径、文件名、命令、标签和日志
function speechLines(text) {
  let s = String(text || '');
  if (s.length > 1500) s = s.slice(0, 1500);
  s = s
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/<[^>\n]{1,200}>/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\w+/g, ' ')
    .replace(/\[(Pasted text|Image|粘贴)[^\]]*\]/gi, ' ')
    .replace(/[A-Za-z]:[\\/]\S*|(?:^|\s)~?\.{0,2}\/[\w./-]+|\S+[\\/]\S+/g, ' ')
    .replace(/[\w-]+\.[A-Za-z][A-Za-z0-9]{0,5}\b/g, ' ');
  const out = [];
  for (const line of s.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (/^[/!$>#]|^(npm|npx|pnpm|yarn|git|node|python3?|pip|cd|ls|dir|cat|rm|mkdir|curl|wget|sudo|docker|conda|code|claude|codex|gemini)\s/i.test(t)) continue;
    if (!HAN.test(t)) {
      if (/^(\t| {2,})\S/.test(line) || (t.match(CODEISH) || []).length >= 2 || t.length > 300) continue;
      const digits = (t.match(/\d/g) || []).length;
      if (digits > t.length * 0.2) continue;
    }
    out.push(t);
  }
  return out;
}

// 一段纯汉字里的候选：有分词器时按词对齐——连着的 1 到几个词拼起来 3–6 个字
// （两个字的「直接」「好像」「你说」是用词习惯，不是说法；「差不多」「看一下」「先别动」算）。
// 没有分词器时退回逐字切，片段的头尾不切在停用词中间（「看一下」里不切出「看一」）
function hanGrams(r, seen) {
  if (segmenter) {
    const w = [];
    for (const x of segmenter.segment(r)) w.push(x.segment);
    for (let i = 0; i < w.length; i++) {
      let g = '';
      for (let j = i; j < w.length; j++) {
        g += w[j];
        if (g.length > 6) break;
        if (!seen.has(g) && sayingOK(g)) seen.add(g);
      }
    }
    return;
  }
  const cut = new Uint8Array(r.length + 1);
  // 「我想」「你要」这种代词开头的不算紧密的词，可以从中间切（「我想一下」里要留「想一下」）
  for (let i = 0; i < r.length - 1; i++) {
    if (/[我你他她它咱]/.test(r[i])) continue;
    for (let j = 2; j <= 4 && i + j <= r.length; j++) if (SAY_STOP_ZH.has(r.slice(i, i + j))) for (let k = i + 1; k < i + j; k++) cut[k] = 1;
  }
  for (let i = 0; i < r.length - 1; i++) {
    if (cut[i]) continue;
    for (let n = 3; n <= 6 && i + n <= r.length; n++) {
      if (cut[i + n]) continue;
      const g = r.slice(i, i + n);
      if (!seen.has(g) && sayingOK(g)) seen.add(g);
    }
  }
}

// 软件替你发的话（应用退出、额度用完后自动续上的那句、续接会话的摘要）不是你说的
const AUTO_MSG = /^(the app was quit|i hit my usage limit|this session is being continued|caveat: the messages below|\[request interrupted)|continue from where you left off|continue the conversation from where/i;

// 一句话里的候选片段（去重后的数组）
export function sayingsOf(text) {
  const seen = new Set();
  if (AUTO_MSG.test(String(text || '').trim())) return [];
  let han = 0;
  for (const line of speechLines(text)) {
    // 汉字：按非汉字切成一段段，技术词也当分隔符
    if (han < SAY_MAX_HAN && HAN.test(line)) {
      TECH_ZH_RE.lastIndex = 0;
      for (const run of line.replace(TECH_ZH_RE, '|').split(/[^一-鿿]+/)) {
        if (run.length < 2) continue;
        const r = run.slice(0, Math.max(0, SAY_MAX_HAN - han));
        han += r.length;
        hanGrams(r, seen);
        if (han >= SAY_MAX_HAN) break;
      }
    }
    // 英文：按标点和汉字切成小句，小句里连续的纯字母词（带撇号的缩写也算）
    for (const clause of line.split(/[^A-Za-z'’\s]+/)) {
      const words = clause.toLowerCase().replace(/’/g, "'").split(/\s+/).filter(Boolean);
      for (let i = 0; i < words.length; i++) {
        for (let n = 1; n <= 3 && i + n <= words.length; n++) {
          const g = words.slice(i, i + n).join(' ');
          if (!seen.has(g) && sayingOK(g)) seen.add(g);
        }
      }
    }
  }
  return [...seen];
}

// 排名：先按「出现在多少天里」，天数一样看一共几次。entries：[[片段, 天数, 次数], ...]；exclude(片段) 为真的不要（项目名、文件名）。
// 互相包含的（「看一下」「你看一下」「讲一下」「我讲一下」）只留一个：长的天数不少于短的 SAY_NEAR，算短的只是长的一部分，留长的；
// 短的天数明显更多，留短的。返回排好的 [[片段, 天数, 次数], ...]
export const SAY_NEAR = 0.6;
export function rankSayings(entries, { exclude = () => false, top = 20, pool = 400 } = {}) {
  const list = entries
    .filter(([s, d, n]) => d > 0 && n > 0 && sayingOK(s) && !exclude(s))
    .sort((a, b) => b[1] - a[1] || b[2] - a[2] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, pool);
  const live = list.filter(([s, d]) => !list.some(([l, ld]) => l !== s && l.length > s.length && l.includes(s) && ld >= SAY_NEAR * d));
  const out = [];
  for (const r of live) {
    if (out.some(([k]) => k.includes(r[0]) || r[0].includes(k))) continue;
    out.push(r);
    if (out.length >= top) break;
  }
  return out;
}
