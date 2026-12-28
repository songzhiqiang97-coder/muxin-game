@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动【末日孤村 (Game2)】本地开发服务器 (http://localhost:5175/)...
start "" http://localhost:5175/
npm run dev -- --port 5175
pause
