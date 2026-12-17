@echo off
chcp 65001 >nul
setlocal
"%~dp0engine\cxyctl.exe" start
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:3000/"
endlocal
