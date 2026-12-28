@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==========================================
echo   遗迹试炼 (Relic Trial) 本地启动器
echo ==========================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 后再运行。
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [首次运行] 正在安装依赖，请稍候...
  call npm install
  if %errorlevel% neq 0 (
    echo [错误] 依赖安装失败，请检查网络。
    pause
    exit /b 1
  )
)

echo 正在启动本地游戏服务器...
echo 浏览器将自动打开 http://localhost:5173/
echo 提示：游玩期间请不要关闭本窗口；结束游玩直接关闭即可。
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5173/"
call npm run dev -- --port 5173
pause
