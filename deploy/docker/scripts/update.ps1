# Updates Elevate to the newest version. Backs up first, and goes back by itself if the new version doesn't start.
param([string]$Version = "")
. "$PSScriptRoot\common.ps1"
Wait-Docker
$current = (Read-Env)["ELEVATE_VERSION"]
if (-not $Version) { $Version = Get-LatestVersion }
if ($Version -eq $current) { Write-Host "Elevate $current is already the newest version." -ForegroundColor Green; return }
Write-Host "Elevate $current -> $Version" -ForegroundColor Cyan

Step "Downloading (Elevate keeps running)"
Get-Images $Version

Step "Backing up"
& "$PSScriptRoot\backup.ps1"
$backup = (Get-Content (Join-Path $Root "backups\status.json") -Raw | ConvertFrom-Json).lastBackupFile

Step "Installing (about a minute)"
$previous = Join-Path $Root "previous"
New-Item -ItemType Directory -Force $previous | Out-Null
Copy-Item (Join-Path $Root "compose.yml"), (Join-Path $Root "Caddyfile") $previous -Force
Set-EnvValue "PREVIOUS_VERSION" $current
Set-EnvValue "PRE_UPDATE_BACKUP" $backup
$started = $false
try {
  Copy-DeployFiles $Version
  Set-EnvValue "ELEVATE_VERSION" $Version
  Compose up -d --remove-orphans
  Compose restart caddy
  $started = Wait-Healthy
} catch { Write-Host $_.Exception.Message -ForegroundColor Red }

if (-not $started) {
  try { Compose logs --tail 40 setup api web } catch { Write-Host $_.Exception.Message }
  Write-Host "`nElevate $Version didn't start. Going back to $current with the data from before the update." -ForegroundColor Red
  & "$PSScriptRoot\undo.ps1" -RestoreDatabase -Yes
  Write-Host "The update was undone and Elevate $current is running. Send a photo of this window to support." -ForegroundColor Red
  exit 1
}
$keep = @($Version, $current)
foreach ($repo in $Api, $Web) {
  & docker image ls $repo --format "{{.Tag}}" | Where-Object { $keep -notcontains $_ } |
    ForEach-Object { $old = "${repo}:$_"; Quiet { docker image rm $old } | Out-Null }
}
Write-Host "`nElevate $Version is running. Staff should reload the page (F5)." -ForegroundColor Green
