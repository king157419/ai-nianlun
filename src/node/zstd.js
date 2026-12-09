// 读「多帧」的 zstd 文件。
// 有的应用（比如 DeepSeek 桌面版）是边写边压，每追加一段就新起一个 zstd 帧接在文件尾。
// Node 自带的 zstdDecompressSync 和流式解压都只解第一帧、后面的静默丢掉，所以这里自己按帧切开，一帧一帧解。
// 帧格式见 RFC 8878 第 3.1 节。只用 Node 自带模块；老版本 Node 没有 zstd 时返回 null。

import fs from 'node:fs';
import zlib from 'node:zlib';

export const hasZstd = typeof zlib.zstdDecompressSync === 'function';

// 返回 buf 里从 pos 开始的这一帧占多少字节；认不出来返回 -1
function frameLen(buf, pos) {
  const n = buf.length;
  if (pos + 4 > n) return -1;
  const magic = buf.readUInt32LE(pos);
  if ((magic & 0xfffffff0) === 0x184d2a50) {
    // 可跳过帧：4 字节魔数 + 4 字节长度 + 内容
    if (pos + 8 > n) return -1;
    const len = 8 + buf.readUInt32LE(pos + 4);
    return pos + len <= n ? len : -1;
  }
  if (magic !== 0xfd2fb528) return -1;
  let p = pos + 4;
  if (p >= n) return -1;
  const fhd = buf[p++];
  const fcsFlag = fhd >> 6;
  const single = (fhd >> 5) & 1;
  const checksum = (fhd >> 2) & 1;
  const didFlag = fhd & 3;
  if (!single) p += 1; // 窗口描述
  p += [0, 1, 2, 4][didFlag];
  p += [single ? 1 : 0, 2, 4, 8][fcsFlag];
  for (;;) {
    if (p + 3 > n) return -1;
    const bh = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
    p += 3;
    const last = bh & 1;
    const type = (bh >> 1) & 3;
    const size = bh >>> 3;
    if (type === 3) return -1;
    p += type === 1 ? 1 : size;
    if (p > n) return -1;
    if (last) break;
  }
  if (checksum) p += 4;
  return p <= n ? p - pos : -1;
}

// 解压一整块（可能多帧）。最后一帧没写完（应用正在写）就丢掉那一段，前面的照常返回。
export function unzstdAll(buf, maxBytes = 512 * 1024 * 1024) {
  if (!hasZstd) return null;
  const parts = [];
  let total = 0;
  let pos = 0;
  while (pos < buf.length) {
    const len = frameLen(buf, pos);
    if (len <= 0) break;
    if (buf.readUInt32LE(pos) === 0xfd2fb528) {
      try {
        const out = zlib.zstdDecompressSync(buf.subarray(pos, pos + len), { maxOutputLength: maxBytes });
        total += out.length;
        if (total > maxBytes) break;
        parts.push(out);
      } catch {
        break;
      }
    }
    pos += len;
  }
  if (!parts.length) return pos === 0 && buf.length ? null : Buffer.alloc(0);
  return parts.length === 1 ? parts[0] : Buffer.concat(parts);
}

export function readZstdAll(file, maxBytes) {
  if (!hasZstd) return null;
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return null;
  }
  return unzstdAll(buf, maxBytes);
}
