@echo off
chcp 65001 >nul
setlocal
"%~dp0engine\cxyctl.exe" bind-phone
if errorlevel 1 (
  pause
  exit /b 1
)
pause
endlocal
