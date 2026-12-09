// 读 zip 压缩包（各家「导出数据」用）。只用 Node 自带模块，不解压到磁盘，只读。
// 做法：从文件尾找「中央目录」，列出每个条目的名字、压缩方式、大小、本地头位置；
// 取内容时跳过本地头，按压缩方式（0 不压缩 / 8 deflate）还原。支持 zip64（大于 4G 或条目超过 65535 个）。
// 不支持加密条目和 deflate 以外的压缩方式（遇到就当读不了，返回 null / false）。

import fs from 'node:fs';
import zlib from 'node:zlib';

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_LOC64 = 0x07064b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;
const MAX_CD = 256 * 1024 * 1024; // 中央目录再大就不认了

function readAt(fd, pos, len) {
  const buf = Buffer.alloc(len);
  let got = 0;
  while (got < len) {
    const n = fs.readSync(fd, buf, got, len - got, pos + got);
    if (n <= 0) break;
    got += n;
  }
  return got === len ? buf : buf.subarray(0, got);
}

function u64(buf, off) {
  const lo = buf.readUInt32LE(off);
  const hi = buf.readUInt32LE(off + 4);
  return hi * 4294967296 + lo;
}

// 列出压缩包里的条目。不是 zip、读不了都返回 null。
// 返回 [{ name, method, flags, csize, usize, lho }]
export function listZip(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const size = fs.fstatSync(fd).size;
    if (size < 22) return null;
    const tailLen = Math.min(size, 22 + 65535 + 20);
    const tailPos = size - tailLen;
    const tail = readAt(fd, tailPos, tailLen);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === SIG_EOCD) {
        e = i;
        break;
      }
    }
    if (e === -1) return null;
    let count = tail.readUInt16LE(e + 10);
    let cdSize = tail.readUInt32LE(e + 12);
    let cdOff = tail.readUInt32LE(e + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {
      // zip64：EOCD 前面 20 字节是 zip64 定位器，指向 zip64 尾记录
      const l = e - 20;
      if (l >= 0 && tail.readUInt32LE(l) === SIG_LOC64) {
        const recOff = u64(tail, l + 8);
        const rec = readAt(fd, recOff, 56);
        if (rec.length === 56 && rec.readUInt32LE(0) === SIG_EOCD64) {
          count = u64(rec, 32);
          cdSize = u64(rec, 40);
          cdOff = u64(rec, 48);
        }
      }
    }
    if (cdSize > MAX_CD || cdOff + cdSize > size) return null;
    const cd = readAt(fd, cdOff, cdSize);
    const out = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cd.readUInt32LE(p) !== SIG_CEN) break;
      const flags = cd.readUInt16LE(p + 8);
      const method = cd.readUInt16LE(p + 10);
      let csize = cd.readUInt32LE(p + 20);
      let usize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let lho = cd.readUInt32LE(p + 42);
      // 第 11 位置 1 表示名字是 UTF-8；否则按规范是 CP437，Node 没有这个编码，用 latin1 凑合（只影响非英文文件名）
      const name = cd.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
      // zip64 扩展字段：哪个 32 位值是 0xFFFFFFFF，就按顺序从扩展里取 64 位的真值
      let x = p + 46 + nameLen;
      const xEnd = x + extraLen;
      while (x + 4 <= xEnd) {
        const id = cd.readUInt16LE(x);
        const len = cd.readUInt16LE(x + 2);
        if (id === 0x0001) {
          let q = x + 4;
          if (usize === 0xffffffff && q + 8 <= x + 4 + len) (usize = u64(cd, q)), (q += 8);
          if (csize === 0xffffffff && q + 8 <= x + 4 + len) (csize = u64(cd, q)), (q += 8);
          if (lho === 0xffffffff && q + 8 <= x + 4 + len) (lho = u64(cd, q)), (q += 8);
        }
        x += 4 + len;
      }
      out.push({ name: name.replace(/\\/g, '/'), method, flags, csize, usize, lho });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  } catch {
    return null;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {}
  }
}

// 条目数据在文件里从哪开始（跳过本地头；本地头里的名字和扩展长度可能和中央目录不同，必须现读）
function dataStart(fd, entry) {
  const h = readAt(fd, entry.lho, 30);
  if (h.length < 30 || h.readUInt32LE(0) !== SIG_LOC) return -1;
  return entry.lho + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
}

function usable(entry) {
  return entry && !(entry.flags & 1) && (entry.method === 0 || entry.method === 8);
}

// 整个条目读进内存。太大（超过 maxBytes）或读不了返回 null。
export function readEntry(file, entry, maxBytes = 512 * 1024 * 1024) {
  if (!usable(entry) || entry.usize > maxBytes) return null;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const start = dataStart(fd, entry);
    if (start < 0) return null;
    const raw = readAt(fd, start, entry.csize);
    if (entry.method === 0) return raw;
    return zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, maxBytes) });
  } catch {
    return null;
  } finally {
    try {
      if (fd !== undefined) fs.closeSync(fd);
    } catch {}
  }
}

// 只解开条目开头的一小段（用来嗅探内容是谁家的），返回字符串；读不了返回 ''
export function readEntryHead(file, entry, bytes = 256 * 1024) {
  if (!usable(entry)) return '';
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const start = dataStart(fd, entry);
    if (start < 0) return '';
    if (entry.method === 0) return readAt(fd, start, Math.min(bytes, entry.csize)).toString('utf8');
    const raw = readAt(fd, start, Math.min(entry.csize, Math.max(bytes, 64 * 1024)));
    let out;
    try {
      out = zlib.inflateRawSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
    } catch {
      return '';
    }
    return out.subarray(0, bytes).toString('utf8');
  } catch {
    return '';
  } finally {
    try {
      if (fd !== undefined) fs.closeSync(fd);
    } catch {}
  }
}

// 流式解开一个条目，一块一块交给 onChunk(Buffer)。几百 MB 的条目也不用整个放进内存。
// 返回 Promise<boolean>：读完为 true，出错为 false（已经交出去的块不收回）。
export function streamEntry(file, entry, onChunk) {
  return new Promise((resolve) => {
    if (!usable(entry)) return resolve(false);
    let start;
    try {
      const fd = fs.openSync(file, 'r');
      try {
        start = dataStart(fd, entry);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return resolve(false);
    }
    if (start < 0) return resolve(false);
    if (entry.csize === 0) return resolve(true);
    const src = fs.createReadStream(file, { start, end: start + entry.csize - 1, highWaterMark: 1024 * 1024 });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    const feed = (c) => {
      try {
        onChunk(c);
      } catch {
        src.destroy();
        finish(false);
      }
    };
    src.on('error', () => finish(false));
    if (entry.method === 0) {
      src.on('data', feed);
      src.on('end', () => finish(true));
      return;
    }
    const inf = zlib.createInflateRaw();
    inf.on('data', feed);
    inf.on('end', () => finish(true));
    inf.on('error', () => finish(false));
    src.pipe(inf);
  });
}

// 是不是 zip：看开头 4 个字节
export function isZip(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = readAt(fd, 0, 4);
    return b.length === 4 && (b.readUInt32LE(0) === SIG_LOC || b.readUInt32LE(0) === SIG_EOCD);
  } catch {
    return false;
  } finally {
    try {
      if (fd !== undefined) fs.closeSync(fd);
    } catch {}
  }
}
