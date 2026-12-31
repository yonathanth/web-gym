<#
  Installs Elevate on the gym server. Needs Docker Desktop. In PowerShell as administrator:
    irm https://github.com/yonathanth/web-gym/releases/latest/download/install.ps1 | iex
  Safe to run again: settings, data and the owner account are kept.
#>
param(
  [string]$Address = "",
  [string]$Version = "",
  [string]$Folder = "C:\Elevate",
  [string]$HttpsPort = "443",
  [string]$BackupTime = "21:00"
)
$ErrorActionPreference = "Stop"
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw "Right-click PowerShell, choose 'Run as administrator', then try again." }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Install Docker Desktop first, then open a new PowerShell window and try again." }
$ErrorActionPreference = "Continue"; & docker info *> $null; $dockerOk = $LASTEXITCODE -eq 0; $ErrorActionPreference = "Stop"
if (-not $dockerOk) { throw "Docker isn't running. Open Docker Desktop, wait for 'Engine running', then try again." }

if (-not $Version) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $Version = (Invoke-RestMethod "https://api.github.com/repos/yonathanth/web-gym/releases/latest" -UseBasicParsing).tag_name.TrimStart("v")
}
Write-Host "Elevate $Version" -ForegroundColor Cyan
$image = "ghcr.io/yonathanth/elevate-api:$Version"
if ($Version -notlike "local*") {
  & docker pull $image
  if ($LASTEXITCODE -ne 0) { throw "The download failed. Check the internet connection and try again." }
}
New-Item -ItemType Directory -Force $Folder, "$Folder\backups", "$Folder\public" | Out-Null
$id = (& docker create $image).Trim()
$ErrorActionPreference = "Continue"; & docker cp "${id}:/deploy/." $Folder *> $null; $copied = $LASTEXITCODE -eq 0; & docker rm $id *> $null; $ErrorActionPreference = "Stop"
if (-not $copied) { throw "Couldn't unpack the server files into $Folder." }
. "$Folder\scripts\common.ps1"
Get-Images $Version

Step "Settings"
function New-Secret { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); return ,$b }
function New-Password { return -join ((New-Secret) | ForEach-Object { $_.ToString("x2") }) }
$isNew = -not (Test-Path $EnvFile)
if ($isNew -and -not $Address) {
  $found = @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.InterfaceAlias -notmatch "vEthernet|WSL" } | ForEach-Object { $_.IPv4Address.IPAddress })
  $Address = Read-Host "This server's fixed address [$($found[0])]"
  if (-not $Address) { $Address = $found[0] }
}
if ($Address -and $Address -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "'$Address' isn't an IP address like 192.168.1.10." }
if ($isNew) {
  $backupKey = [Convert]::ToBase64String((New-Secret))
  [IO.File]::WriteAllLines($EnvFile, [string[]]@(
    "POSTGRES_PASSWORD=$(New-Password)", "DB_APP_PASSWORD=$(New-Password)",
    "DATA_ENCRYPTION_KEY=$([Convert]::ToBase64String((New-Secret)))", "BACKUP_ENCRYPTION_KEY=$backupKey", "HTTPS_PORT=$HttpsPort"
  ))
}
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls $EnvFile /inheritance:r /grant:r "*S-1-5-32-544:F" "*S-1-5-18:F" "${user}:F" | Out-Null
& icacls "$Folder\backups" /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "${user}:(OI)(CI)F" | Out-Null
if ($Address) { Set-EnvValue "SERVER_ADDRESS" $Address }
Set-EnvValue "ELEVATE_VERSION" $Version
if ($isNew) {
  Write-Host "`nBACKUP KEY. Write it down and keep it away from this computer. It is shown only once," -ForegroundColor Yellow
  Write-Host "and backups can't be opened without it:`n`n  $backupKey`n" -ForegroundColor Yellow
  Read-Host "Press Enter once you have written it down" | Out-Null
}
$HttpsPort = (Read-Env)["HTTPS_PORT"]

Step "Starting"
$rule = "Elevate HTTPS"
Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $HttpsPort -Action Allow -Profile Private, Domain | Out-Null
Compose up -d --remove-orphans
if (-not (Wait-Healthy)) { Compose logs --tail 40 setup api web caddy; throw "Elevate didn't start. Send the lines above to support." }

$ownerQuery = "SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.is_owner"
function Test-Owner { return [int](Compose exec -T db psql -U webgym -d webgym -Atc $ownerQuery) -gt 0 }
if (-not (Test-Owner)) {
  Step "Owner account"
  do {
    $env:SEED_OWNER_EMAIL = Read-Host "Owner email"
    $env:SEED_OWNER_NAME = Read-Host "Owner full name"
    $secure = Read-Host "First password (12+ characters; a new one is chosen at sign-in)" -AsSecureString
    $env:SEED_OWNER_PASSWORD = (New-Object Net.NetworkCredential("", $secure)).Password
    try { Compose run --rm -e SEED_OWNER_EMAIL -e SEED_OWNER_NAME -e SEED_OWNER_PASSWORD setup }
    catch { Write-Host "That didn't work. Read the message above and try again." -ForegroundColor Red }
    finally { Remove-Item Env:SEED_OWNER_EMAIL, Env:SEED_OWNER_NAME, Env:SEED_OWNER_PASSWORD -ErrorAction SilentlyContinue }
  } until (Test-Owner)
}

Step "Certificate, backups and shortcuts"
Compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$Folder\public\webgym-root.crt"
Copy-Item "$Folder\scripts\trust-ca.ps1" "$Folder\public" -Force
[IO.File]::WriteAllText("$Folder\public\Set up this PC.cmd", "@echo off`r`npowershell -NoProfile -Command `"Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -NoExit -File \`"%~dp0trust-ca.ps1\`"'`"`r`n")
Import-Certificate -FilePath "$Folder\public\webgym-root.crt" -CertStoreLocation Cert:\LocalMachine\Root | Out-Null

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Folder\scripts\backup.ps1`""
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName "Elevate backup" -Action $action -Trigger (New-ScheduledTaskTrigger -Daily -At $BackupTime) -Settings $settings -User $user -Force | Out-Null
& powercfg /change standby-timeout-ac 0

$desktop = [Environment]::GetFolderPath("Desktop")
$run = "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"$Folder\scripts\{0}`"`r`npause`r`n"
[IO.File]::WriteAllText("$desktop\Update Elevate.cmd", ($run -f "update.ps1"))
[IO.File]::WriteAllText("$desktop\Undo last Elevate update.cmd", ($run -f "undo.ps1"))

Write-Host "`nElevate is running at $(Get-Site)" -ForegroundColor Green
Write-Host "  Other PCs: copy $Folder\public to a USB stick and double-click 'Set up this PC' on each one, once."
Write-Host "  Certificate fingerprint: $((New-Object Security.Cryptography.X509Certificates.X509Certificate2 "$Folder\public\webgym-root.crt").Thumbprint)"
Write-Host "  Backups run daily at $BackupTime. For USB copies, put an empty file named WEBGYM-BACKUP.txt on the drive and leave it plugged in."
if (Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq "Public" -and $_.InterfaceAlias -notmatch "vEthernet|WSL" }) {
  Write-Host "  This network is set to Public, so other PCs can't connect. Change it to Private in Settings > Network & internet." -ForegroundColor Yellow
}
