#Requires -RunAsAdministrator
<#
  Updates Web Gym to the latest version of the branch the server is on.
  Takes a backup first, builds before stopping anything, then migrates and restarts.
  powershell -ExecutionPolicy Bypass -File C:\WebGym\app\deploy\windows\update.ps1
#>
$ErrorActionPreference = "Stop"
$App = "C:\WebGym\app"
function Run([string]$exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { Write-Host "error: $exe $($arguments -join ' ') failed" -ForegroundColor Red; exit 1 }
}

Push-Location $App
try {
  Write-Host "== Backup before updating" -ForegroundColor Cyan
  & node scripts/backup-task.mjs
  if ($LASTEXITCODE -eq 1) { Write-Host "error: the backup failed, so the update was not started." -ForegroundColor Red; exit 1 }

  Write-Host "== Getting the new version" -ForegroundColor Cyan
  if (git status --porcelain --untracked-files=no) { Write-Host "error: files in $App were changed by hand. Undo those changes first." -ForegroundColor Red; exit 1 }
  $before = git rev-parse --short HEAD
  Run "git" @("pull", "--ff-only")
  $after = git rev-parse --short HEAD
  if ($before -eq $after) { Write-Host "Already up to date ($after)."; exit 0 }

  Write-Host "== Building $after" -ForegroundColor Cyan
  Run "pnpm" @("install", "--frozen-lockfile")
  Run "pnpm" @("build")

  Write-Host "== Applying database changes" -ForegroundColor Cyan
  Stop-Service webgym-caddy, webgym-web, webgym-api
  Run "pnpm" @("db:deploy")
  Run "node" @("scripts/db-roles.mjs")
  icacls (Join-Path $App "apps\web\.next") /grant "NT AUTHORITY\LocalService:(OI)(CI)M" /T /Q | Out-Null
  Start-Service webgym-api, webgym-web, webgym-caddy

  Start-Sleep -Seconds 5
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/health" -TimeoutSec 15
  Write-Host "Updated $before -> $after. API: $($health.status), database: $($health.database)" -ForegroundColor Green
} finally { Pop-Location }
