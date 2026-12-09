// 测试用：让 nianlun 以为自己在一个 80×30 的真彩终端里，按键从标准输入（管道）读。
// 父进程往标准输入写按键序列，从标准输出收全部控制码。
Object.defineProperty(process.stdout, 'isTTY', { value: true });
Object.defineProperty(process.stdout, 'columns', { value: 80 });
Object.defineProperty(process.stdout, 'rows', { value: 30 });
process.stdout.getColorDepth = () => 24;
Object.defineProperty(process.stdin, 'isTTY', { value: true });
process.stdin.setRawMode = () => process.stdin;
const { main } = await import('../../src/cli/main.js');
await main(process.argv.slice(2));
