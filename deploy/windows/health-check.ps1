<#
  Runs every 5 minutes as a scheduled task. Restarts a stopped service, and writes problems to the
  Windows Application event log (source "WebGym") so they show in Event Viewer.
#>
$ErrorActionPreference = "Continue"
$Root = "C:\WebGym"

function Report([string]$message, [string]$level = "Warning", [int]$id = 1001) {
  Write-EventLog -LogName Application -Source "WebGym" -EntryType $level -EventId $id -Message $message
  Add-Content -Path (Join-Path $Root "logs\health.log") -Value "$(Get-Date -Format s) $level $message"
}

$pg = Get-Service "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
foreach ($svc in @($pg.Name, "webgym-api", "webgym-web", "webgym-caddy")) {
  if (-not $svc) { continue }
  $s = Get-Service $svc -ErrorAction SilentlyContinue
  if (-not $s) { Report "Service $svc is not installed." "Error" 1002; continue }
  if ($s.Status -ne "Running") {
    Report "Service $svc was $($s.Status); starting it." "Warning" 1003
    try { Start-Service $svc } catch { Report "Could not start ${svc}: $($_.Exception.Message)" "Error" 1004 }
  }
}

try {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/health" -TimeoutSec 10
  if ($health.database -ne "up") { Report "The API is running but cannot reach the database." "Error" 1005 }
} catch {
  Report "The API health check failed: $($_.Exception.Message)" "Error" 1006
}

$drive = Get-PSDrive -Name ($Root.Substring(0, 1))
if ($drive.Free -lt 5GB) { Report ("Disk {0}: has only {1:N1} GB free." -f $drive.Name, ($drive.Free / 1GB)) "Warning" 1007 }

$statusFile = Join-Path $Root "data\backups\status.json"
if (Test-Path $statusFile) {
  $status = Get-Content $statusFile -Raw | ConvertFrom-Json
  if ($status.lastBackupAt -and ((Get-Date) - [datetime]$status.lastBackupAt).TotalHours -gt 36) { Report "The last backup is more than 36 hours old." "Warning" 1008 }
}

$log = Join-Path $Root "logs\health.log"
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.1" -Force }
