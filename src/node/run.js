// 把一组文件读成一份统计。主进程和子进程都用这一个函数。
import { addEvent, compactShard, newShard } from '../core/shard.js';
import { makeClock } from '../core/time.js';
import { sourceById } from '../sources/index.js';

const clocks = new Map();
export function clockOf(zone) {
  let c = clocks.get(zone);
  if (!c) clocks.set(zone, (c = makeClock(zone)));
  return c;
}

export async function runGroup(group, { year, zone }, onBytes) {
  const src = sourceById(group.src);
  const shard = newShard(group.src);
  const clock = clockOf(zone);
  const ctx = {
    state: {},
    year,
    emit: (ev) => addEvent(shard, ev, clock, year),
    bad: () => shard.meta.bad++,
    bytes: onBytes || (() => {}),
  };
  for (const file of group.files) {
    try {
      await src.parse(file, ctx);
    } catch {
      shard.meta.bad++;
    }
    shard.meta.files++;
    shard.meta.bytes += file.size || 0;
  }
  return compactShard(shard);
}
