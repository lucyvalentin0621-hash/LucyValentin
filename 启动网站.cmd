@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Vocab Trail

set "NODE_EXE="
for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"

if not defined NODE_EXE if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not defined NODE_EXE if exist "C:\Program Files (x86)\nodejs\node.exe" set "NODE_EXE=C:\Program Files (x86)\nodejs\node.exe"
if not defined NODE_EXE if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"

if not defined NODE_EXE (
  echo Node.js was not found.
  echo Install Node.js 20 or newer and try again.
  echo.
  pause
  exit /b 1
)

if not exist ".env" (
  copy /Y ".env.example" ".env" >nul
  echo Created .env configuration file.
)

set "APP_PORT=3000"
for /f "tokens=1,* delims==" %%A in ('findstr /B /I /C:"PORT=" ".env" 2^>nul') do (
  if not "%%B"=="" set "APP_PORT=%%B"
)

findstr /I /C:"replace-with-your-server-side-key" ".env" >nul 2>nul
if not errorlevel 1 (
  echo.
  echo [Notice] AI_API_KEY is not configured.
  echo Local bilingual entry is fully available and uses 0 AI tokens.
  echo AI recognition is optional and remains disabled.
  echo.
)

echo Starting Vocab Trail...
echo Browser address: http://localhost:%APP_PORT%
echo.
echo Keep this window open. Press Ctrl+C or close it to stop.
echo.

if /I not "%VOCAB_NO_BROWSER%"=="1" (
  start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:%APP_PORT%'"
)
"%NODE_EXE%" server.js

echo.
echo Website stopped.
pause
