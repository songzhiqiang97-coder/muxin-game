@echo off
chcp 65001 >nul
cd /d "%~dp0"

netstat -ano | findstr ":5175 " | findstr "LISTENING" >nul 2>&1
if %errorlevel%==0 (
  echo 检测到【末日孤村 (Game2)】服务已在 http://localhost:5175/ 运行，正在打开页面...
  start "" http://localhost:5175/
  exit /b 0
)

echo 正在启动【末日孤村 (Game2)】本地开发服务器 (http://localhost:5175/)...
start /b cmd /c "timeout /t 2 /nobreak >nul && start "" http://localhost:5175/"
npm run dev -- --port 5175 --strictPort
pause
