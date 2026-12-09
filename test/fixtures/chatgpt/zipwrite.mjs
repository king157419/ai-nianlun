// 测试用的小 zip 写入器（只给样例生成脚本用）。支持：deflate / 不压缩、数据描述符（标志位 3）、强制 zip64。
import zlib from 'node:zlib';

function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
}
function u64(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
}

export function makeZip(entries, { zip64 = false, descriptor = false } = {}) {
  const chunks = [];
  const central = [];
  let off = 0;
  const DOS_TIME = 0x6000; // 12:00
  const DOS_DATE = ((2026 - 1980) << 9) | (3 << 5) | 10; // 2026-03-10
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const method = e.method === 0 ? 0 : 8;
    const comp = method === 8 ? zlib.deflateRawSync(data) : data;
    const crc = zlib.crc32(data);
    const name = Buffer.from(e.name, 'utf8');
    const flags = 0x800 | (descriptor ? 8 : 0);
    const ver = zip64 ? 45 : 20;
    const lExtra = zip64 ? Buffer.concat([u16(1), u16(16), u64(data.length), u64(comp.length)]) : Buffer.alloc(0);
    const local = Buffer.concat([
      u32(0x04034b50), u16(ver), u16(flags), u16(method), u16(DOS_TIME), u16(DOS_DATE),
      u32(descriptor ? 0 : crc),
      u32(descriptor ? 0 : zip64 ? 0xffffffff : comp.length),
      u32(descriptor ? 0 : zip64 ? 0xffffffff : data.length),
      u16(name.length), u16(lExtra.length), name, lExtra,
    ]);
    const parts = [local, comp];
    if (descriptor) parts.push(Buffer.concat([u32(0x08074b50), u32(crc), ...(zip64 ? [u64(comp.length), u64(data.length)] : [u32(comp.length), u32(data.length)])]));
    const lho = off;
    for (const p of parts) {
      chunks.push(p);
      off += p.length;
    }
    const cExtra = zip64 ? Buffer.concat([u16(1), u16(24), u64(data.length), u64(comp.length), u64(lho)]) : Buffer.alloc(0);
    central.push(Buffer.concat([
      u32(0x02014b50), u16(ver), u16(ver), u16(flags), u16(method), u16(DOS_TIME), u16(DOS_DATE), u32(crc),
      u32(zip64 ? 0xffffffff : comp.length), u32(zip64 ? 0xffffffff : data.length),
      u16(name.length), u16(cExtra.length), u16(0), u16(0), u16(0), u32(0),
      u32(zip64 ? 0xffffffff : lho), name, cExtra,
    ]));
  }
  const cd = Buffer.concat(central);
  const cdOff = off;
  chunks.push(cd);
  off += cd.length;
  if (zip64) {
    const e64Off = off;
    chunks.push(Buffer.concat([u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(entries.length), u64(entries.length), u64(cd.length), u64(cdOff)]));
    chunks.push(Buffer.concat([u32(0x07064b50), u32(0), u64(e64Off), u32(1)]));
    chunks.push(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(0xffff), u16(0xffff), u32(0xffffffff), u32(0xffffffff), u16(0)]));
  } else {
    chunks.push(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cd.length), u32(cdOff), u16(0)]));
  }
  return Buffer.concat(chunks);
}
