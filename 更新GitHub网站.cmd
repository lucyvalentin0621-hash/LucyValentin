@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Vocab Trail - Publish Update

set "GIT_EXE="
for /f "delims=" %%I in ('where git 2^>nul') do if not defined GIT_EXE set "GIT_EXE=%%I"
if not defined GIT_EXE if exist "C:\Program Files\Git\cmd\git.exe" set "GIT_EXE=C:\Program Files\Git\cmd\git.exe"
if not defined GIT_EXE if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\cmd\git.exe" set "GIT_EXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\cmd\git.exe"

if not defined GIT_EXE (
  echo Git was not found.
  pause
  exit /b 1
)

echo Checking for project changes...
"%GIT_EXE%" add -A
"%GIT_EXE%" diff --cached --quiet
if errorlevel 1 (
  for /f "tokens=1-4 delims=/-. " %%A in ('date /t') do set "TODAY=%%A-%%B-%%C"
  for /f "tokens=1-2 delims=: " %%A in ('time /t') do set "NOW=%%A:%%B"
  "%GIT_EXE%" commit -m "Update site %TODAY% %NOW%"
)

echo Pushing to GitHub...
"%GIT_EXE%" push origin main
if errorlevel 1 (
  echo.
  echo Push failed. Check your network or GitHub sign-in, then run this script again.
  pause
  exit /b 1
)

echo.
echo Update pushed. GitHub Pages will redeploy automatically.
pause
