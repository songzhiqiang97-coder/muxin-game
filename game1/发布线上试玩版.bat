@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================================
echo   遗迹试炼 (Relic Trial) 一键更新线上试玩版
echo   固定网址: https://songzhiqiang97-coder.github.io/muxin-game-demo/
echo ==================================================
echo.

echo [1/3] 正在编译最新网页版...
call npm run build
if %errorlevel% neq 0 (
  echo [错误] 编译失败，请检查代码后重试。
  pause
  exit /b 1
)

echo [2/3] 正在打包静态文件...
set "TMP_DEPLOY=%TEMP%\muxin-game-demo-deploy"
if exist "%TMP_DEPLOY%" rmdir /s /q "%TMP_DEPLOY%"
mkdir "%TMP_DEPLOY%"
xcopy /E /I /Y "dist\*" "%TMP_DEPLOY%\" >nul
type nul > "%TMP_DEPLOY%\.nojekyll"

echo [3/3] 正在推送到固定在线试玩仓库...
pushd "%TMP_DEPLOY%"
git init -b main >nul
git add .
git commit -m "deploy: update online web demo" >nul
git remote add origin https://github.com/songzhiqiang97-coder/muxin-game-demo.git
git push -u origin main --force
set "PUSH_ERR=%errorlevel%"
popd
rmdir /s /q "%TMP_DEPLOY%"

if %PUSH_ERR% neq 0 (
  echo [错误] 推送失败，请确认已登录 GitHub 且网络正常。
  pause
  exit /b 1
)

echo.
echo [成功] 发布完成！约 30~60 秒后生效。
echo 朋友直接刷新固定网址即可玩最新版：
echo https://songzhiqiang97-coder.github.io/muxin-game-demo/
echo.
pause
