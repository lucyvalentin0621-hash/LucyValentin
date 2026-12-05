@echo off
setlocal
cd /d "%~dp0"
title Vocab Trail - Package Cloud Site

if not exist "public\index.html" (
  echo public\index.html was not found.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$source = (Resolve-Path 'public').Path; $target = Join-Path (Get-Location) 'cloud-site-upload.zip'; if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }; Compress-Archive -Path (Join-Path $source '*') -DestinationPath $target -CompressionLevel Optimal; Write-Output ('Created: ' + $target)"

echo.
echo Upload cloud-site-upload.zip to Cloudflare Pages.
pause
