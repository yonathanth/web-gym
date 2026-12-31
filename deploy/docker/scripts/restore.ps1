<#
  Puts a backup back:
    powershell -ExecutionPolicy Bypass -File C:\Elevate\scripts\restore.ps1 -File C:\Elevate\backups\webgym-....dump.enc
  The data being replaced is kept in a separate database, not deleted.
#>
param([Parameter(Mandatory = $true)][string]$File, [switch]$Yes, [switch]$NoStart)
. "$PSScriptRoot\common.ps1"
Wait-Docker
if (-not (Test-Path $File)) { throw "$File not found." }
$name = Split-Path -Leaf $File
if (-not $Yes) {
  Write-Host "Anything entered after this backup was made will no longer be in Elevate: $name" -ForegroundColor Yellow
  if ((Read-Host "Type RESTORE to continue") -cne "RESTORE") { Write-Host "Cancelled. Nothing was changed."; return }
}
$inside = Join-Path $Root "backups\$name"
if ((Resolve-Path $File).Path -ne $inside) {
  Copy-Item $File $inside -Force
  if (Test-Path "$File.sha256") { Copy-Item "$File.sha256" "$inside.sha256" -Force }
}

$stamp = Get-Date -Format "yyyyMMddHHmmss"
Step "Reading the backup"
Compose run --rm -T backup node /app/scripts/restore.mjs "/backups/$name" --target "webgym_restored_$stamp"
Step "Switching to it"
Compose stop api web
Compose exec -T db psql -U webgym -d postgres -v ON_ERROR_STOP=1 -q `
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'webgym'" `
  -c "ALTER DATABASE webgym RENAME TO webgym_replaced_$stamp" `
  -c "ALTER DATABASE webgym_restored_$stamp RENAME TO webgym" | Out-Null
Write-Host "The replaced data is kept as webgym_replaced_$stamp."
if (-not $NoStart) {
  Compose up -d
  if (-not (Wait-Healthy)) { throw "Elevate didn't start. Send a photo of this window to support." }
  Write-Host "Restored." -ForegroundColor Green
}
