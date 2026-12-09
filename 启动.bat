@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 这台电脑还没有装 Node.js。请先到 https://nodejs.org 下载安装，再双击这个文件。
  pause
  exit /b 1
)
node bin\nianlun.js gui
pause
