@echo off
setlocal
cd /d "%~dp0"
title Vocab Trail - AI Settings

if not exist ".env" copy /Y ".env.example" ".env" >nul

echo ==========================================
echo  Vocab Trail - AI Settings
echo ==========================================
echo.
echo Opening .env in Notepad.
echo.
echo Fill in AI_API_KEY and confirm AI_BASE_URL / AI_MODEL.
echo Keep the API key private. Save the file, close Notepad,
echo then run the website startup script.
echo.
pause

notepad ".env"

echo.
echo Configuration closed. Next, run the website startup script.
pause
