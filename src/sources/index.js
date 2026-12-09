// 所有读取器的登记表。加一家新的 AI：写一个读取器文件，在这里加一行。
import claude from './claude.js';
import codex from './codex.js';
import antigravity from './antigravity.js';
import gemini from './gemini.js';
import cursor from './cursor.js';
import deepseek from './deepseek.js';
import openclaw from './openclaw.js';
import workbuddy from './workbuddy.js';
import kimi from './kimi.js';
import opencode from './opencode.js';
import copilot from './copilot.js';
import kiro from './kiro.js';
import chatgpt from './chatgpt.js';
import claudeweb from './claudeweb.js';
import pi from './pi.js';
import ollama from './ollama.js';

export const sources = [claude, codex, antigravity, gemini, cursor, deepseek, openclaw, workbuddy, kimi, opencode, copilot, kiro, chatgpt, claudeweb, pi, ollama];

export function sourceById(id) {
  return sources.find((s) => s.id === id);
}
