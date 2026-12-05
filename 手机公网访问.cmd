@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Vocab Trail - Public Phone Access

set "APP_PORT=3000"
for /f "tokens=1,* delims==" %%A in ('findstr /B /I /C:"PORT=" ".env" 2^>nul') do (
  if not "%%B"=="" set "APP_PORT=%%B"
)

powershell -NoProfile -Command "try { $r=Invoke-WebRequest -Uri 'http://localhost:%APP_PORT%/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if errorlevel 1 (
  set "NODE_EXE="
  for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
  if not defined NODE_EXE if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"
  if not defined NODE_EXE if exist "C:\Program Files (x86)\nodejs\node.exe" set "NODE_EXE=C:\Program Files (x86)\nodejs\node.exe"
  if not defined NODE_EXE if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"

  if not defined NODE_EXE (
    echo Node.js was not found. Run the normal website startup script first.
    pause
    exit /b 1
  )

  echo Starting the local website in a separate window...
  start "Vocab Trail Server" "%NODE_EXE%" server.js
  timeout /t 3 /nobreak >nul
)

where ssh >nul 2>nul
if errorlevel 1 (
  echo Windows OpenSSH is not installed.
  echo Open Windows Settings, Optional Features, then install OpenSSH Client.
  pause
  exit /b 1
)

echo.
echo ============================================================
echo  Public phone access
echo ============================================================
echo.
echo Keep this window open while using the website on your phone.
echo A temporary HTTPS address will appear below.
echo Copy that address and open it on the phone.
echo The address changes after you restart this script.
echo.
echo Press Ctrl+C or close this window to stop public access.
echo.

ssh -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 80:localhost:%APP_PORT% nokey@localhost.run

echo.
echo Public access stopped.
pause
