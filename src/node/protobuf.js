// 极简 protobuf 线格式解码器：没有 schema，只认三种线类型（varint、定长 32/64 位、长度前缀）。
// 解出来是 { 字段号: [值, …] }：varint 给 Number（超过 2^53 的会失精度，够统计用）；
// 定长给 Buffer；长度前缀给 Buffer（可能是字符串，也可能是嵌套消息，由调用者决定怎么看）。
// 纯 JS，零依赖；坏数据返回 null，绝不抛错。

// 解一层。buf 是 Buffer / Uint8Array。
export function decode(buf) {
  if (!buf || !buf.length) return buf && buf.length === 0 ? {} : null;
  const out = {};
  const n = buf.length;
  let i = 0;
  while (i < n) {
    // 读 tag
    let tag = 0;
    let mul = 1;
    let b;
    do {
      if (i >= n) return null;
      b = buf[i++];
      tag += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80 && mul < 2 ** 35);
    if (b & 0x80) return null;
    const field = Math.floor(tag / 8);
    const wt = tag & 7;
    if (field < 1) return null;
    let v;
    if (wt === 0) {
      v = 0;
      mul = 1;
      let k = 0;
      do {
        if (i >= n || k > 9) return null;
        b = buf[i++];
        v += (b & 0x7f) * mul;
        mul *= 128;
        k++;
      } while (b & 0x80);
    } else if (wt === 2) {
      let len = 0;
      mul = 1;
      do {
        if (i >= n) return null;
        b = buf[i++];
        len += (b & 0x7f) * mul;
        mul *= 128;
      } while (b & 0x80 && mul < 2 ** 35);
      if (b & 0x80 || i + len > n) return null;
      v = buf.subarray(i, i + len);
      i += len;
    } else if (wt === 1) {
      if (i + 8 > n) return null;
      v = buf.subarray(i, i + 8);
      i += 8;
    } else if (wt === 5) {
      if (i + 4 > n) return null;
      v = buf.subarray(i, i + 4);
      i += 4;
    } else return null; // 3/4 是废弃的 group，6/7 不存在：当成坏数据
    const arr = out[field];
    if (arr) arr.push(v);
    else out[field] = [v];
  }
  return out;
}

// 取某字段的第一个值
export function first(m, f) {
  const a = m && m[f];
  return a ? a[0] : undefined;
}

// 取某字段的全部值
export function all(m, f) {
  return (m && m[f]) || [];
}

// 把某字段当嵌套消息解开（第一个值）
export function sub(m, f) {
  const v = first(m, f);
  return v && typeof v !== 'number' ? decode(v) : null;
}

// 顺着字段号一路往下走：get(m, 1, 4, 2) 相当于 m.1.4.2；中途是消息就解开
export function get(m, ...path) {
  let cur = m;
  for (let k = 0; k < path.length; k++) {
    if (!cur) return undefined;
    const v = first(cur, path[k]);
    if (k === path.length - 1) return v;
    if (v === undefined || typeof v === 'number') return undefined;
    cur = decode(v);
  }
  return undefined;
}

// 当 UTF-8 字符串读
export function str(v) {
  if (v === undefined || v === null || typeof v === 'number') return '';
  return Buffer.from(v.buffer, v.byteOffset, v.length).toString('utf8');
}

// 当整数读（varint 字段）；不是数字就给 0
export function num(v) {
  return typeof v === 'number' ? v : 0;
}
