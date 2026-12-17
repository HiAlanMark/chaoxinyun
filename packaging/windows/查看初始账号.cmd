@echo off
chcp 65001 >nul
setlocal
"%~dp0engine\cxyctl.exe" credentials
if errorlevel 1 (
  pause
  exit /b 1
)
pause
endlocal
