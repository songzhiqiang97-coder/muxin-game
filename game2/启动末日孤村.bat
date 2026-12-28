@echo off
chcp 65001 >nul
cd /d "%~dp0"

netstat -ano | findstr ":5175 " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto :already_running

if not exist "node_modules" (
  echo [首次运行] 正在安装依赖，请稍候...
  call npm install
)

echo 正在启动【末日孤村 Game2】本地开发服务器 http://localhost:5175/ ...
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:5175/'"
call npm run dev -- --port 5175 --strictPort
pause
exit /b 0

:already_running
echo 检测到【末日孤村 Game2】服务已在 http://localhost:5175/ 运行，正在打开浏览器...
start "" "http://localhost:5175/"
exit /b 0