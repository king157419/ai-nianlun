// 每家 AI 在报告里的名字和墨色。卡片、成绩单、文字版、分享图一律用 name，同一家只有一个叫法。颜色是我们自己配的一套低饱和墨色，不是各家的商标色。
export const BRANDS = {
  claude: { name: 'Claude Code', full: 'Claude Code', ink: '#b5694a', soft: '#f3e3d9', tone: '赭石' },
  codex: { name: 'Codex', full: 'OpenAI Codex', ink: '#3f7d6e', soft: '#dcebe6', tone: '松绿' },
  antigravity: { name: 'Antigravity', full: 'Google Antigravity', ink: '#4a6fa5', soft: '#dfe7f2', tone: '靛青' },
  gemini: { name: 'Gemini', full: 'Gemini 命令行', fullEn: 'Gemini CLI', ink: '#7a6aa8', soft: '#e7e2f1', tone: '藤紫' },
  cursor: { name: 'Cursor', full: 'Cursor', ink: '#5b6470', soft: '#e3e6ea', tone: '墨灰' },
  deepseek: { name: 'DeepSeek', full: 'DeepSeek', ink: '#3c68b0', soft: '#dce5f4', tone: '海蓝' },
  openclaw: { name: 'OpenClaw', full: 'OpenClaw', ink: '#c2543f', soft: '#f5dfd9', tone: '朱红' },
  workbuddy: { name: 'WorkBuddy', full: 'WorkBuddy', ink: '#5a9367', soft: '#e0eee3', tone: '竹青' },
  kimi: { name: 'Kimi', full: 'Kimi Code', ink: '#5f86a6', soft: '#dfe9f0', tone: '月蓝' },
  opencode: { name: 'OpenCode', full: 'OpenCode', ink: '#8a6d4b', soft: '#ece3d8', tone: '茶褐' },
  copilot: { name: 'Copilot', full: 'GitHub Copilot', ink: '#6a5d8c', soft: '#e4e0ed', tone: '黛紫' },
  kiro: { name: 'Kiro', full: 'Kiro', ink: '#9272b0', soft: '#ece3f3', tone: '丁香' },
  chatgpt: { name: 'ChatGPT', full: 'ChatGPT', ink: '#a8893a', soft: '#f1e8d2', tone: '土黄' },
  claudeweb: { name: 'Claude 网页版', full: 'Claude 网页版', nameEn: 'Claude.ai', fullEn: 'Claude.ai', ink: '#c98d5f', soft: '#f5e8db', tone: '杏色' },
  pi: { name: 'Pi', full: 'Pi 编程智能体', fullEn: 'Pi coding agent', ink: '#4f7f8f', soft: '#dde9ec', tone: '石青' },
  ollama: { name: 'Ollama', full: 'Ollama 桌面版', fullEn: 'Ollama app', ink: '#9a6b7a', soft: '#f0e2e6', tone: '豆沙' },
  all: { name: '全部', full: '聚合版', nameEn: 'All', fullEn: 'All AIs', ink: '#4b4640', soft: '#ebe6dd', tone: '墨' },
};

export const ORDER = ['claude', 'codex', 'antigravity', 'gemini', 'cursor', 'deepseek', 'openclaw', 'workbuddy', 'kimi', 'opencode', 'copilot', 'kiro', 'chatgpt', 'claudeweb', 'pi', 'ollama'];

export function brand(id) {
  return BRANDS[id] || { name: id, full: id, ink: '#6b665f', soft: '#e9e5de', tone: '墨' };
}

// 按语言取名字：英文有自己的写法就用，没有就和中文一样
export function brandText(id, lang) {
  const b = brand(id);
  return lang === 'en' ? { name: b.nameEn || b.name, full: b.fullEn || b.full } : { name: b.name, full: b.full };
}
