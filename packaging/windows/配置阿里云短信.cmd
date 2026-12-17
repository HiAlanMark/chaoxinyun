@echo off
chcp 65001 >nul
setlocal
"%~dp0engine\cxyctl.exe" sms
if errorlevel 1 goto failed
"%~dp0engine\cxyctl.exe" stop
if errorlevel 1 goto failed
"%~dp0engine\cxyctl.exe" start
if errorlevel 1 goto failed
pause
exit /b 0
:failed
pause
exit /b 1
