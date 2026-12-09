// 模型名归一：同一个模型的几种写法合成一个，统计、排行、折合费用都按归一后的名字算。
// 规则（docs/读取器约定.md 里也写了）：
//   1. 小写，去掉服务方前缀（anthropic/…、models/…）、方括号和圆括号；空格、下划线换成 -。
//   2. 思考强度后缀合并：-minimal / -low / -medium / -high / -xhigh / -thinking（如 gemini-4-neon-xhigh → gemini-4-neon）。
//   3. 上下文长度后缀合并：[1m]、-1m、-256k 这类、-short / -long（如 k3-256k → k3、glm-52-short → glm-52）。
//   4. 编排模式：主模型派子任务时记下的变体名，归到它背后的那个模型
//      （orchestrator-carbon、gemini-pro-orchestrator → gemini-4-carbon；orchestrator-neon → gemini-4-neon；
//       gemini-4-hydrogen-tiered / -orchestrator → gemini-4-hydrogen）。
//   5. Claude 的点号写法换成官方 id 的连字符写法：claude-opus-5.5 → claude-opus-5-5。
//   不合并：-pro、-mini、-flash、-max、-free、-codex 以及 sol / luna / terra / astra 这类档位名——它们是不同的模型或不同的价钱。
const EFFORT = /-(minimal|low|medium|high|xhigh|thinking)$/;
const CONTEXT = /-(\d+k|1m|short|long)$/;
const ORCH = [
  [/^(orchestrator-|gemini-pro-orchestrator-?)(argon|g1-pro)$/, 'gemini-4-argon'],
  [/^(orchestrator-|gemini-pro-orchestrator-?)neon$/, 'gemini-4-neon'],
  [/^(orchestrator-|gemini-pro-orchestrator-?)hydrogen$/, 'gemini-4-hydrogen'],
  [/^(orchestrator-carbon|gemini-pro-orchestrator|orchestrator)$/, 'gemini-4-carbon'],
  [/^(gemini-4-hydrogen-(tiered|orchestrator))$/, 'gemini-4-hydrogen'],
];

export function modelKey(name) {
  if (name == null) return '';
  let s = String(name).trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/\[(1m|\d+k)\]/g, '-$1'); // claude-opus-4-8[1m] → claude-opus-4-8-1m，下面当上下文后缀去掉
  s = s
    .replace(/^.*\//, '')
    .replace(/[()[\]]/g, ' ')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/-tiered(?=-|$)/, s.startsWith('gemini-4-hydrogen') ? '-tiered' : '');
  // 后缀可能叠着写（-high-1m、-256k-thinking），一层层剥，剥到太短就停
  for (let i = 0; i < 4; i++) {
    const next = s.replace(EFFORT, '').replace(CONTEXT, '');
    if (next === s || next.length < 2) break;
    s = next;
  }
  for (const [re, id] of ORCH) if (re.test(s)) return id;
  s = s.replace(/^(claude-[a-z]+-\d+)\.(\d+)(?=-|$)/, '$1-$2');
  return s;
}
