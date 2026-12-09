// 子进程：领一批文件组，各自读完把统计交回去
import { parentPort, workerData } from 'node:worker_threads';
import { runGroup } from './run.js';

process.removeAllListeners('warning');
const { groups, opts } = workerData;
let pending = 0;
let last = 0;
let cur = ''; // 正在读哪一家（进度里按家显示）
function onBytes(n) {
  pending += n;
  const now = Date.now();
  if (now - last > 120) {
    parentPort.postMessage({ type: 'bytes', n: pending, src: cur });
    pending = 0;
    last = now;
  }
}
for (const g of groups) {
  if (pending) parentPort.postMessage({ type: 'bytes', n: pending, src: cur });
  pending = 0;
  cur = g.src;
  const shard = await runGroup(g, opts, onBytes);
  parentPort.postMessage({ type: 'group', key: g.key, shard });
}
if (pending) parentPort.postMessage({ type: 'bytes', n: pending, src: cur });
parentPort.postMessage({ type: 'done' });
