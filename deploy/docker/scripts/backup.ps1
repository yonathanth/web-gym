# Backs up the database, then copies the backup to the USB drive that has WEBGYM-BACKUP.txt on it.
. "$PSScriptRoot\common.ps1"
Wait-Docker 900
$backups = Join-Path $Root "backups"
$statusFile = Join-Path $backups "status.json"

Compose run --rm -T backup | Out-Host

$status = Get-Content $statusFile -Raw | ConvertFrom-Json
$file = Join-Path $backups $status.lastBackupFile
if (-not (Test-Path $file)) { throw "The backup file is missing." }
function Set-Status([string]$name, $value) { $status | Add-Member -NotePropertyName $name -NotePropertyValue $value -Force }

$usb = Get-PSDrive -PSProvider FileSystem | Where-Object { Test-Path -LiteralPath (Join-Path $_.Root "WEBGYM-BACKUP.txt") } | Select-Object -First 1
Set-Status "error" $null
if ($usb) {
  try {
    $target = Join-Path $usb.Root "ElevateBackups"
    New-Item -ItemType Directory -Force $target | Out-Null
    Copy-Item $file, "$file.sha256" $target -Force
    if ((Get-FileHash (Join-Path $target $status.lastBackupFile)).Hash -ne (Get-FileHash $file).Hash) { throw "the copy doesn't match" }
    Get-ChildItem $target -Filter "webgym-*.dump.enc" | Sort-Object Name -Descending | Select-Object -Skip 60 |
      ForEach-Object { Remove-Item $_.FullName, "$($_.FullName).sha256" -ErrorAction SilentlyContinue }
    Set-Status "lastUsbCopyAt" ((Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ"))
    Write-Host "Copied to $target"
  } catch { Set-Status "error" "Copy to the USB drive failed: $($_.Exception.Message)" }
} else {
  Set-Status "error" "No backup drive found. Plug in the USB drive that has WEBGYM-BACKUP.txt in its top folder."
}
Set-Status "usbDrive" $(if ($usb) { $usb.Root } else { $null })
Set-Status "freeBytes" (Get-PSDrive (Split-Path -Qualifier $Root).TrimEnd(":")).Free
[IO.File]::WriteAllText($statusFile, ($status | ConvertTo-Json))
if ($status.error) { Write-Host $status.error -ForegroundColor Yellow }
