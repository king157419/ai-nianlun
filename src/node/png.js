// 分享图 SVG → PNG：本机有 Edge 或 Chrome 的话，用无头模式打开 SVG 截一张（2 倍清晰度）。
// 找不到浏览器、截图失败、超时，都安静地返回 null，只给 SVG，不报错。不联网：只打开本机文件。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function onPath(names) {
  const dirs = String(process.env.PATH || '').split(path.delimiter);
  for (const d of dirs) for (const n of names) {
    const p = path.join(d, n);
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch {}
  }
  return null;
}

export function findBrowser() {
  if (process.env.NIANLUN_BROWSER) return process.env.NIANLUN_BROWSER;
  let list = [];
  if (process.platform === 'win32') {
    const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) list.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    list = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'];
  } else {
    const p = onPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable']);
    if (p) list.push(p);
  }
  return list.find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  }) || null;
}

// svgFile → pngFile。返回写出的 PNG 路径，做不到返回 null。
export function svgToPng(svgFile, pngFile, { width = 1080, height = 1350, scale = 2, timeout = 40000 } = {}) {
  const exe = findBrowser();
  if (!exe) return Promise.resolve(null);
  let tmp;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nianlun-'));
    fs.rmSync(pngFile, { force: true });
  } catch {
    return Promise.resolve(null);
  }
  // 单独的用户目录：不碰已经开着的浏览器，也不带任何登录状态
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio', '--user-data-dir=' + tmp, '--force-device-scale-factor=' + scale, '--window-size=' + width + ',' + height, '--screenshot=' + pngFile, pathToFileURL(svgFile).href];
  return new Promise((resolve) => {
    let child;
    const finish = () => {
      clearTimeout(timer);
      setTimeout(() => {
        try {
          fs.rmSync(tmp, { recursive: true, force: true });
        } catch {}
      }, 300);
      try {
        resolve(fs.statSync(pngFile).size > 0 ? pngFile : null);
      } catch {
        resolve(null);
      }
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, timeout);
    try {
      child = spawn(exe, args, { stdio: 'ignore', windowsHide: true });
    } catch {
      clearTimeout(timer);
      return resolve(null);
    }
    child.on('error', finish);
    child.on('exit', finish);
  });
}
