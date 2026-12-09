// 把 package.json 里的仓库地址同步进中英文 README 首屏的「git clone」那一段（两个注释标记之间）。
// 仓库地址只在 package.json 的 repository 里写一处；改了之后跑一次 npm run readme。测试会盯着两边是否一致。
// 还没有仓库地址时，首屏写成「git clone <仓库地址>」（英文 <repo-url>），一眼看得出是要换的提示。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function cloneURL(pkg) {
  const r = pkg.repository;
  const url = String((r && (r.url || r)) || '')
    .replace(/^git\+/, '')
    .replace(/^git@github\.com:/, 'https://github.com/');
  return url && !url.endsWith('.git') ? url + '.git' : url;
}

export const CLONE_HINT = { zh: '<仓库地址>', en: '<repo-url>' };

export function cloneBlock(pkg, lang = 'zh') {
  const real = cloneURL(pkg);
  const url = real || CLONE_HINT[lang];
  const dir = (real && path.basename(real, '.git')) || pkg.name;
  return ['```bash', `git clone ${url}`, `cd ${dir}`, 'npm install -g .', pkg.bin && pkg.bin.nianlun ? 'nianlun' : pkg.name, '```'].join('\n');
}

const START = '<!-- clone:start -->';
const END = '<!-- clone:end -->';

export function syncText(text, pkg, lang = 'zh') {
  const a = text.indexOf(START);
  const b = text.indexOf(END);
  if (a < 0 || b < a) return text;
  return text.slice(0, a + START.length) + '\n' + cloneBlock(pkg, lang) + '\n' + text.slice(b);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const f of ['README.md', 'README.en.md']) {
    const p = path.join(ROOT, f);
    const before = fs.readFileSync(p, 'utf8');
    const after = syncText(before, pkg, f.includes('.en.') ? 'en' : 'zh');
    if (after !== before) fs.writeFileSync(p, after);
    console.log((after !== before ? '已更新 ' : '不用改 ') + f);
  }
}
