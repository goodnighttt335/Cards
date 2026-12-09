@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem WorkBuddy injects ELECTRON_RUN_AS_NODE=1, which prevents Electron from starting.
set "ELECTRON_RUN_AS_NODE="

if not exist "node_modules\electron\dist\electron.exe" (
  echo [!] Electron binary missing, running npm install...
  call npm install || exit /b 1
)

if "%~1"=="build" (
  echo [*] Rebuilding...
  call npm run build || exit /b 1
)

if not exist "dist\main\main\main.js" (
  echo [*] First run, building...
  call npm run build || exit /b 1
)

echo [*] Starting Cards Desktop...
start "" "%~dp0node_modules\electron\dist\electron.exe" .
