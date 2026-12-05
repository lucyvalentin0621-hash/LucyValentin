$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $projectRoot "public\cloud-config.js"

Write-Host "============================================================"
Write-Host " Vocab Trail - Supabase Cloud Configuration"
Write-Host "============================================================"
Write-Host ""
Write-Host "Open the Supabase project and click the green Connect button."
Write-Host "Copy the Project URL. It looks like:"
Write-Host "  https://abcdefgh.supabase.co"
Write-Host ""
$supabaseUrl = (Read-Host "Paste Project URL").Trim().TrimEnd("/")

if ($supabaseUrl -notmatch '^https://[A-Za-z0-9.-]+\.supabase\.co$') {
  Write-Host ""
  Write-Host "The Project URL format is invalid." -ForegroundColor Red
  Write-Host "Expected example: https://abcdefgh.supabase.co"
  exit 1
}

Write-Host ""
Write-Host "Open Project Settings > API Keys."
Write-Host "Copy the public Publishable key, or the legacy anon public key."
Write-Host "Do NOT copy Secret key or service_role."
Write-Host ""
$publishableKey = (Read-Host "Paste Publishable/anon key").Trim()

if ([string]::IsNullOrWhiteSpace($publishableKey)) {
  Write-Host "The key cannot be empty." -ForegroundColor Red
  exit 1
}

if ($publishableKey -match '^sb_secret_' -or
    $publishableKey -match 'service_role') {
  Write-Host ""
  Write-Host "This is a secret/service role key and must not be used." -ForegroundColor Red
  Write-Host "Use the Publishable key instead."
  exit 1
}

$escapedUrl = $supabaseUrl.Replace("\", "\\").Replace('"', '\"')
$escapedKey = $publishableKey.Replace("\", "\\").Replace('"', '\"')
$content = @"
/*
 * Public Supabase browser configuration.
 * Never place the service_role or secret key in this file.
 */
globalThis.VOCAB_CLOUD_CONFIG = globalThis.VOCAB_CLOUD_CONFIG || {
  supabaseUrl: "$escapedUrl",
  supabaseAnonKey: "$escapedKey",
};
"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($configPath, $content, $utf8NoBom)

Write-Host ""
Write-Host "Configuration saved successfully." -ForegroundColor Green
Write-Host "Project host: $([uri]$supabaseUrl).Host"
Write-Host "Key type: publishable/public"
Write-Host ""
Write-Host "Close the local website window, run the startup script again,"
Write-Host "then press Ctrl+F5 in the browser before logging in."
