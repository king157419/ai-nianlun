// 网页版的本机小服务：只监听 127.0.0.1，只给这台电脑自己的浏览器用。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT } from './engine.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

// variant(lang)：演示数据按显示语言另出一份（项目名、口头禅也跟着换语言）；真实数据没有它，永远是同一份
// report 可以是还在读的 Promise：网页先打开，/api/progress 报读取进度（progress() 给出 { found, read, total, ready }，按字节），
// /api/report 等读完再回。
export async function serve(report, { port = 0, variant = null, progress = null } = {}) {
  const byLang = {};
  const ready = Promise.resolve(report);
  let done = !(report && typeof report.then === 'function');
  ready.then(() => (done = true), () => (done = true));
  const server = http.createServer((req, res) => {
    try {
      // 只认本机来的请求，防止别的网页借浏览器偷偷访问
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return end(res, 403, '只能在本机访问');
      const origin = req.headers.origin;
      if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return end(res, 403, '只能在本机访问');
      const p = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);

      if (p === '/api/progress') {
        const g = (progress && progress()) || {};
        const out = { ready: done, found: g.found || 0, read: done ? g.total || g.read || 0 : g.read || 0, total: g.total || 0 };
        res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
        return res.end(JSON.stringify(out));
      }
      if (p === '/api/report') {
        const lang = new URL(req.url, 'http://127.0.0.1').searchParams.get('lang');
        ready.then(
          (got) => {
            let body = got;
            if (variant && (lang === 'zh' || lang === 'en')) body = byLang[lang] || (byLang[lang] = variant(lang));
            res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
            res.end(JSON.stringify(body));
          },
          () => end(res, 500, '读取出错了')
        );
        return;
      }
      // 静态文件：只开放 web/ 和 src/core/
      let file = null;
      if (p === '/' || p === '/index.html') file = path.join(ROOT, 'web', 'index.html');
      else if (/^\/src\/core\/[\w.-]+\.js$/.test(p)) file = path.join(ROOT, p);
      else if (/^\/[\w./-]+$/.test(p) && !p.includes('..')) file = path.join(ROOT, 'web', p);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return end(res, 404, '没有这个文件');
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch {
      end(res, 500, '出错了');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return { server, url: 'http://127.0.0.1:' + server.address().port + '/' };
}

function end(res, code, msg) {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(msg);
}
