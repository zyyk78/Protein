@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 没有找到 Node.js，请先安装 nodejs.org 的 LTS 版本。
  pause
  exit /b 1
)
echo 启动本地服务器 http://127.0.0.1:8787/
start "" "http://127.0.0.1:8787/"
node server.js 8787
pause
