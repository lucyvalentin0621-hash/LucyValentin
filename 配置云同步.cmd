@echo off
setlocal
cd /d "%~dp0"
title Vocab Trail - Cloud Sync Settings

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\configure-cloud.ps1"

echo.
echo If a red error was shown, run this script again.
pause
