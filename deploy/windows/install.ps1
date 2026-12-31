#Requires -RunAsAdministrator
<#
  Installs Web Gym on this Windows machine as services that start at boot.
  Run from an elevated PowerShell:  powershell -ExecutionPolicy Bypass -File C:\WebGym\app\deploy\windows\install.ps1 -GymHost 192.168.1.10
  Safe to run again: existing secrets, database and owner account are kept.
#>
param(
  [Parameter(Mandatory = $true)][string]$GymHost,
  [string]$BackupTime = "23:30",
  [string]$PgService = ""
)

$ErrorActionPreference = "Stop"
$Root = "C:\WebGym"
$App = Join-Path $Root "app"
$EnvFile = Join-Path $App ".env"

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "error: $text" -ForegroundColor Red; exit 1 }
function RandomSecret([int]$bytes) {
  $b = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return [Convert]::ToBase64String($b)
}
function UrlSafe([string]$s) { return ($s -replace '[+/=]', '') }
function Psql([string]$user, [string]$password, [string]$db, [string]$query) {
  $env:PGPASSWORD = $password
  try {
    $out = & $script:psql -h 127.0.0.1 -U $user -d $db -At -v ON_ERROR_STOP=1 -c $query
    if ($LASTEXITCODE -ne 0) { Fail "psql as $user failed" }
    return $out
  } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
}
function Run([string]$exe, [string[]]$arguments, [hashtable]$extraEnv = @{}) {
  $saved = @{}
  foreach ($k in $extraEnv.Keys) { $saved[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $extraEnv[$k]) }
  try {
    & $exe @arguments
    if ($LASTEXITCODE -ne 0) { Fail "$exe $($arguments -join ' ') failed with exit code $LASTEXITCODE" }
  } finally {
    foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k]) }
  }
}

Step "Checking prerequisites"
if ((Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path -ne $App) { Fail "The repository must be at $App (found it at $(Resolve-Path (Join-Path $PSScriptRoot '..\..')))." }
$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) { Fail "Node.js 22 LTS is not installed. Install it from nodejs.org (Windows Installer, .msi)." }
$nodeMajor = [int]((& $Node --version).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 22) { Fail "Node.js 22 or newer is required (found $(& $Node --version))." }
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { Run "corepack" @("enable") }
foreach ($f in @("bin\caddy.exe", "bin\WinSW-x64.exe")) {
  if (-not (Test-Path (Join-Path $Root $f))) { Fail "Missing $Root\$f. See docs\deployment-windows.md, step 2." }
}
if (-not $PgService) { $PgService = (Get-Service "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1).Name }
if (-not $PgService) { Fail "PostgreSQL 16 is not installed as a Windows service. Install it with the EDB installer first." }
$PgBin = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $PgBin) { Fail "psql.exe not found under C:\Program Files\PostgreSQL." }
$PgBin = $PgBin.DirectoryName
Write-Host "Node $(& $Node --version), PostgreSQL service $PgService, tools in $PgBin"

Step "Creating folders"
foreach ($d in @("bin", "data", "data\caddy", "data\backups", "logs", "services", "public")) { New-Item -ItemType Directory -Force (Join-Path $Root $d) | Out-Null }

Step "Configuration and secrets"
if (Test-Path $EnvFile) {
  Write-Host "Keeping the existing $EnvFile"
} else {
  $ownerPw = UrlSafe (RandomSecret 24)
  $appPw = UrlSafe (RandomSecret 24)
  $backupKey = RandomSecret 32
  @"
NODE_ENV=production
POSTGRES_DB=webgym
POSTGRES_USER=webgym
MIGRATION_DATABASE_URL=postgresql://webgym:$ownerPw@127.0.0.1:5432/webgym?schema=public
DATABASE_URL=postgresql://webgym_app:$appPw@127.0.0.1:5432/webgym?schema=public
DB_APP_USER=webgym_app
DB_APP_PASSWORD=$appPw
API_PORT=4000
API_HOST=127.0.0.1
WEB_ORIGIN=https://$GymHost
LOG_LEVEL=info
FISCAL_PROVIDER=manual
DATA_ENCRYPTION_KEY=$(RandomSecret 32)
BACKUP_MODE=direct
BACKUP_DIR=$Root\data\backups
BACKUP_KEEP_DAYS=30
BACKUP_USB_KEEP=60
BACKUP_STATUS_FILE=$Root\data\backups\status.json
BACKUP_ENCRYPTION_KEY=$backupKey
"@ | Set-Content -Path $EnvFile -Encoding ascii
  Write-Host ""
  Write-Host "BACKUP KEY - write this down and keep it somewhere safe away from this computer." -ForegroundColor Yellow
  Write-Host "Without it, no backup can ever be restored:" -ForegroundColor Yellow
  Write-Host "  $backupKey" -ForegroundColor Yellow
  Read-Host "Press Enter once you have stored the backup key"
}
icacls $EnvFile /inheritance:r /grant:r "Administrators:F" "SYSTEM:F" "NT AUTHORITY\LocalService:R" | Out-Null
$envValues = @{}
Get-Content $EnvFile | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $envValues[$Matches[1]] = $Matches[2] }
if ($envValues["WEB_ORIGIN"] -ne "https://$GymHost") { Fail "WEB_ORIGIN in $EnvFile is $($envValues['WEB_ORIGIN']) but -GymHost is $GymHost. Fix one so they match." }
$ownerUrl = [Uri]$envValues["MIGRATION_DATABASE_URL"]
$ownerPw = [Uri]::UnescapeDataString($ownerUrl.UserInfo.Split(":")[1])

Step "Database"
$script:psql = Join-Path $PgBin "psql.exe"
$super = Read-Host "Password of the PostgreSQL 'postgres' superuser (set during the PostgreSQL install)" -AsSecureString
$superPw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($super))
$sql = @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'webgym') THEN CREATE ROLE webgym LOGIN CREATEDB PASSWORD '$ownerPw';
  ELSE ALTER ROLE webgym LOGIN CREATEDB PASSWORD '$ownerPw'; END IF;
END `$`$;
ALTER SYSTEM SET listen_addresses = 'localhost';
ALTER SYSTEM SET password_encryption = 'scram-sha-256';
ALTER SYSTEM SET log_connections = 'on';
ALTER SYSTEM SET log_disconnections = 'on';
"@
Psql "postgres" $superPw "postgres" $sql | Out-Null
if (-not (Psql "postgres" $superPw "postgres" "SELECT 1 FROM pg_database WHERE datname = 'webgym'")) {
  Psql "postgres" $superPw "postgres" "CREATE DATABASE webgym OWNER webgym" | Out-Null
}
$superPw = $null
Restart-Service $PgService
Start-Sleep -Seconds 3

Step "Building the app"
Push-Location $App
try {
  Run "pnpm" @("install", "--frozen-lockfile")
  Run "pnpm" @("build")
  Run "pnpm" @("db:deploy")
  Run "node" @("scripts/db-roles.mjs") @{ PATH = "$PgBin;$env:PATH" }
  $owners = Psql "webgym" $ownerPw "webgym" "SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.is_owner AND u.status = 'active'"
  if ([int]$owners -gt 0) {
    Run "pnpm" @("db:seed")
  } else {
    Write-Host "Create the first owner account (they will set up two-step sign-in at first sign-in)."
    $ownerEmail = Read-Host "Owner email"
    $ownerName = Read-Host "Owner full name"
    $ownerPass = Read-Host "Owner password (12+ characters, three of: lower, upper, digits, symbols)" -AsSecureString
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($ownerPass))
    Run "pnpm" @("db:seed") @{ SEED_OWNER_EMAIL = $ownerEmail; SEED_OWNER_NAME = $ownerName; SEED_OWNER_PASSWORD = $plain }
    $plain = $null
  }
} finally { Pop-Location }

Step "Permissions for the service account"
icacls $App /grant "NT AUTHORITY\LocalService:(OI)(CI)RX" /T /Q | Out-Null
icacls $EnvFile /inheritance:r /grant:r "Administrators:F" "SYSTEM:F" "NT AUTHORITY\LocalService:R" | Out-Null
foreach ($d in @("logs", "data\caddy")) { icacls (Join-Path $Root $d) /grant "NT AUTHORITY\LocalService:(OI)(CI)M" /Q | Out-Null }
icacls (Join-Path $App "apps\web\.next") /grant "NT AUTHORITY\LocalService:(OI)(CI)M" /T /Q | Out-Null
icacls (Join-Path $Root "data\backups") /inheritance:r /grant:r "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "NT AUTHORITY\LocalService:(OI)(CI)R" /Q | Out-Null

Step "Windows services"
foreach ($svc in @("webgym-api", "webgym-web", "webgym-caddy")) {
  $exe = Join-Path $Root "services\$svc.exe"
  $xml = Join-Path $Root "services\$svc.xml"
  if (Get-Service $svc -ErrorAction SilentlyContinue) { & $exe stop | Out-Null; & $exe uninstall | Out-Null }
  Copy-Item (Join-Path $Root "bin\WinSW-x64.exe") $exe -Force
  (Get-Content (Join-Path $PSScriptRoot "services\$svc.xml") -Raw).Replace("{{NODE}}", $Node).Replace("{{ROOT}}", $Root).Replace("{{PG_SERVICE}}", $PgService).Replace("{{GYM_HOST}}", $GymHost) | Set-Content $xml -Encoding utf8
  Run $exe @("install")
}
foreach ($svc in @("webgym-api", "webgym-web", "webgym-caddy")) { Start-Service $svc }

Step "Firewall"
Get-NetFirewallRule -DisplayName "Web Gym*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "Web Gym HTTPS" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Private, Domain | Out-Null
Write-Host "Port 443 open on private networks only. The API (4000), web (3000) and database ports listen on 127.0.0.1 only."

Step "HTTPS certificate"
$rootCrt = Join-Path $Root "data\caddy\pki\authorities\local\root.crt"
for ($i = 0; $i -lt 30 -and -not (Test-Path $rootCrt); $i++) { Start-Sleep -Seconds 1 }
if (-not (Test-Path $rootCrt)) { Fail "Caddy did not create its certificate authority. Check $Root\logs\webgym-caddy*.log" }
Copy-Item $rootCrt (Join-Path $Root "public\webgym-root.crt") -Force
Copy-Item (Join-Path $PSScriptRoot "trust-ca.ps1") (Join-Path $Root "public\trust-ca.ps1") -Force
Import-Certificate -FilePath $rootCrt -CertStoreLocation Cert:\LocalMachine\Root | Out-Null

Step "Scheduled tasks"
if (-not [System.Diagnostics.EventLog]::SourceExists("WebGym")) { New-EventLog -LogName Application -Source "WebGym" }
$backupAction = New-ScheduledTaskAction -Execute $Node -Argument "scripts\backup-task.mjs" -WorkingDirectory $App
$backupTrigger = New-ScheduledTaskTrigger -Daily -At $BackupTime
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName "Web Gym backup" -Action $backupAction -Trigger $backupTrigger -Settings $settings -User "SYSTEM" -RunLevel Highest -Force | Out-Null
$healthAction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$App\deploy\windows\health-check.ps1`""
$healthTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName "Web Gym health check" -Action $healthAction -Trigger $healthTrigger -Settings $settings -User "SYSTEM" -RunLevel Highest -Force | Out-Null
[Environment]::SetEnvironmentVariable("PATH", "$PgBin;" + [Environment]::GetEnvironmentVariable("PATH", "Machine"), "Machine")

Step "Checking it works"
Start-Sleep -Seconds 5
try {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/health" -TimeoutSec 10
  Write-Host "API: $($health.status), database: $($health.database)"
} catch { Fail "The API is not answering. Check $Root\logs\webgym-api*.log" }

Write-Host ""
Write-Host "Web Gym is installed." -ForegroundColor Green
Write-Host "  Address for staff:   https://$GymHost"
Write-Host "  On each front-desk PC: copy $Root\public to a USB stick and run trust-ca.ps1 there once, as administrator."
Write-Host "  Prepare the backup USB drive: create an empty file named WEBGYM-BACKUP.txt in its top folder."
Write-Host "  Nightly backup at $BackupTime. Check it the next morning on the dashboard."
