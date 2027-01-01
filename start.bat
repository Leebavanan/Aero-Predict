@echo off
setlocal
rem One-step launcher for AeroPredict AI. Extra arguments are passed to start.ps1
rem e.g.  start.bat -Port 8010 -NoBrowser
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 (
  echo.
  echo AeroPredict AI stopped with an error. See the messages above.
  pause
)
endlocal
