$ErrorActionPreference = "Stop"

$source = "C:\Users\Administrator\Documents\english-vocab-trainer"
$destination = "E:\english-vocab-trainer"
$sourceZip = "C:\Users\Administrator\Documents\english-vocab-trainer.zip"
$destinationZip = "E:\english-vocab-trainer.zip"
$logPath = "E:\english-vocab-trainer-transfer.log"

if (Test-Path -LiteralPath $destination) {
  throw "Destination already exists: $destination"
}
if (!(Test-Path -LiteralPath $source)) {
  throw "Source project was not found: $source"
}

Copy-Item -LiteralPath $source -Destination "E:\" -Recurse -Force

$zipSource = Join-Path $destination "cloud-site-upload.zip"
$projectZip = $destinationZip
if (Test-Path -LiteralPath $projectZip) {
  Remove-Item -LiteralPath $projectZip -Force
}
Compress-Archive -LiteralPath $destination -DestinationPath $projectZip -CompressionLevel Optimal

$summary = @(
  "Transfer completed: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
  "Source: $source",
  "Destination: $destination",
  "Project archive: $projectZip",
  "Cloud upload package: $zipSource"
)
$summary | Set-Content -LiteralPath $logPath -Encoding utf8
Write-Output ($summary -join [Environment]::NewLine)
