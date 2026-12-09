// 时间换算：把毫秒时间戳换成某个时区里的「年月日、几点、星期几」。
// 不用任何第三方库；浏览器和 Node 都能跑。

export function systemZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function makeClock(zone) {
  let fmt = null;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    zone = 'UTC';
  }
  const cache = new Map();

  // 这个整点对应的时区偏移（分钟）。按小时缓存，夏令时也不会错。
  function offsetAt(hourBucket) {
    let off = cache.get(hourBucket);
    if (off !== undefined) return off;
    if (!fmt) {
      off = 0;
    } else {
      const base = hourBucket * 3600000;
      const p = {};
      for (const part of fmt.formatToParts(new Date(base))) p[part.type] = part.value;
      const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
      off = Math.round((asUTC - base) / 60000);
    }
    cache.set(hourBucket, off);
    return off;
  }

  const d = new Date(0);
  function parts(t) {
    const off = offsetAt(Math.floor(t / 3600000));
    d.setTime(t + off * 60000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return {
      y,
      m,
      d: day,
      h: d.getUTCHours(),
      min: d.getUTCMinutes(),
      wd: d.getUTCDay(),
      key: y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day,
    };
  }

  return { zone, parts };
}

export function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInYear(y) {
  return isLeap(y) ? 366 : 365;
}

const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

// 'YYYY-MM-DD' 是这一年的第几天（从 0 数）
export function dayIndex(key) {
  const y = +key.slice(0, 4);
  const m = +key.slice(5, 7);
  const d = +key.slice(8, 10);
  return CUM[m - 1] + d - 1 + (m > 2 && isLeap(y) ? 1 : 0);
}

export function keyOfIndex(y, idx) {
  const d = new Date(Date.UTC(y, 0, 1 + idx));
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
}

export function monthDays(y) {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
}

// 各种来源的时间写法统一成毫秒。认：毫秒数、秒数、ISO 字符串。
export function toMs(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') {
    if (v > 1e14) return Math.floor(v / 1000); // 微秒
    if (v > 1e11) return v; // 毫秒
    if (v > 1e8) return v * 1000; // 秒
    return NaN;
  }
  if (typeof v === 'string') {
    if (/^\d+(\.\d+)?$/.test(v)) return toMs(+v);
    const t = Date.parse(v);
    return Number.isNaN(t) ? NaN : t;
  }
  return NaN;
}
