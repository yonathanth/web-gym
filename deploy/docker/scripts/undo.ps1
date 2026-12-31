# Goes back to the version before the last update. Data is kept unless -RestoreDatabase is given.
param([switch]$RestoreDatabase, [switch]$Yes)
. "$PSScriptRoot\common.ps1"
Wait-Docker
$values = Read-Env
$previous = $values["PREVIOUS_VERSION"]
if (-not $previous) { Write-Host "There is no update to undo."; return }
if (-not $Yes) {
  Write-Host "This goes back from $($values['ELEVATE_VERSION']) to $previous. All data is kept." -ForegroundColor Yellow
  if ((Read-Host "Type UNDO to continue") -cne "UNDO") { Write-Host "Cancelled. Nothing was changed."; return }
  & "$PSScriptRoot\backup.ps1"
}
if ((Quiet { docker image inspect "${Api}:$previous" "${Web}:$previous" }) -ne 0) { Get-Images $previous }
if ($RestoreDatabase) { & "$PSScriptRoot\restore.ps1" -File (Join-Path $Root "backups\$($values['PRE_UPDATE_BACKUP'])") -Yes -NoStart }
Copy-Item (Join-Path $Root "previous\*") $Root -Force
Set-EnvValue "ELEVATE_VERSION" $previous
Set-EnvValue "PREVIOUS_VERSION" ""
Compose up -d --remove-orphans
Compose restart caddy
if (-not (Wait-Healthy)) { throw "Elevate $previous didn't start. Send a photo of this window to support." }
Write-Host "`nElevate is back on $previous. Staff should reload the page (F5)." -ForegroundColor Green
