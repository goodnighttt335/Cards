@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

rem WorkBuddy injects ELECTRON_RUN_AS_NODE=1, which prevents Electron from starting.
set "ELECTRON_RUN_AS_NODE="

if not exist "node_modules\electron\dist\electron.exe" (
  echo [!] Electron binary missing, running npm install...
  call npm install
  if errorlevel 1 goto :failed
)

rem Always rebuild so switching branches or editing sources cannot launch stale dist files.
echo [*] Building the current Cards Desktop sources...
call npm run build
if errorlevel 1 goto :failed

echo [*] Starting Cards Desktop...
start "" "%~dp0node_modules\electron\dist\electron.exe" .
exit /b 0

:failed
echo [!] Build failed. Cards was not started. See the error above.
pause
exit /b 1
