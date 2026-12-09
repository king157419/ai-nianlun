// 按行读大文件：一块一块读进来，在字节层面找换行；
// 读取器可以先在字节上看一眼（want），不要的行连解码都省了。几个 G 的记录靠这个才读得快。

import fs from 'node:fs';

const CHUNK = 4 * 1024 * 1024;
const MAX_LINE = 64 * 1024 * 1024; // 再长的单行直接丢掉

export function eachLine(file, onLine, want, onBytes) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return false;
  }
  const chunk = Buffer.allocUnsafe(CHUNK);
  let carry = null; // 上一块剩下的半行
  let skipping = false; // 正在跳过一条超长行
  try {
    for (;;) {
      const n = fs.readSync(fd, chunk, 0, CHUNK, null);
      if (n <= 0) break;
      if (onBytes) onBytes(n);
      let start = 0;
      for (;;) {
        const nl = chunk.indexOf(10, start);
        if (nl === -1 || nl >= n) break;
        if (skipping) {
          skipping = false;
          carry = null;
        } else {
          let line;
          if (carry) {
            line = Buffer.concat([carry, chunk.subarray(start, nl)]);
            carry = null;
          } else {
            line = chunk.subarray(start, nl);
          }
          if (line.length > 1 && (!want || want(line))) onLine(line.toString('utf8'));
        }
        start = nl + 1;
      }
      if (start < n && !skipping) {
        const rest = chunk.subarray(start, n);
        if (carry) {
          if (carry.length + rest.length > MAX_LINE) {
            carry = null;
            skipping = true;
          } else carry = Buffer.concat([carry, rest]);
        } else carry = Buffer.from(rest);
      }
    }
    if (carry && !skipping && carry.length > 1 && (!want || want(carry))) onLine(carry.toString('utf8'));
  } catch {
    return false;
  } finally {
    fs.closeSync(fd);
  }
  return true;
}

export function readHead(file, bytes = 65536) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.allocUnsafe(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    fs.closeSync(fd);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return '';
  }
}

// 整块内存里按行走一遍（用于解压后的内容）
export function eachLineOfBuffer(buf, onLine, want) {
  let start = 0;
  const n = buf.length;
  while (start < n) {
    let nl = buf.indexOf(10, start);
    if (nl === -1) nl = n;
    if (nl - start > 1) {
      const line = buf.subarray(start, nl);
      if (!want || want(line)) onLine(line.toString('utf8'));
    }
    start = nl + 1;
  }
}

// 读 zstd 压缩的文件（.zst / .zstd）。Node 22.15 以上自带解压；更老的版本返回 null，调用方跳过即可。
import { hasZstd, readZstdAll } from './zstd.js';
export { hasZstd };
export function readZstd(file, maxBytes = 512 * 1024 * 1024) {
  return readZstdAll(file, maxBytes); // 一帧一帧解，边写边压的多帧文件也读得全
}
