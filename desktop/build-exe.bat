@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================
echo   Cards Desktop - 生成 Windows 安装包
echo ============================================
echo.

rem 国内网络下让 electron-builder 从镜像拉 Electron / NSIS 工具链
set "ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/"

call npm run dist
if errorlevel 1 (
  echo.
  echo [x] 打包失败，请把上面的报错发出来。
  pause
  exit /b 1
)

echo.
echo [ok] 产物目录：%~dp0release
echo      Cards-Setup-*.exe     安装版（可选安装路径、建桌面快捷方式）
echo      Cards-*-portable.exe  免安装单文件版
echo.
pause
