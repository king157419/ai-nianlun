#!/bin/sh
# 双击（苹果电脑）或在终端里运行，会在浏览器里打开图形版
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "这台电脑还没有装 Node.js。请先到 https://nodejs.org 下载安装，再运行这个文件。"
  exit 1
fi
exec node bin/nianlun.js gui
