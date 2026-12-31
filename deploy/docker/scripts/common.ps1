$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root ".env"
$Api = "ghcr.io/yonathanth/elevate-api"
$Web = "ghcr.io/yonathanth/elevate-web"

function Step([string]$text) { Write-Host "`n== $text" -ForegroundColor Cyan }

function Compose {
  & docker compose --project-directory $Root -f (Join-Path $Root "compose.yml") --env-file $EnvFile @args
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($args[0]) failed (exit $LASTEXITCODE)." }
}

# Windows PowerShell turns redirected stderr into an error under "Stop", so relax it for this call.
function Quiet([scriptblock]$command) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $command *> $null } finally { $ErrorActionPreference = $previous }
  return $LASTEXITCODE
}

function Wait-Docker([int]$seconds = 0) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Quiet { docker info }) -ne 0) {
    if ((Get-Date) -ge $until) { throw "Docker isn't running. Open Docker Desktop, wait for 'Engine running', then try again." }
    Start-Sleep -Seconds 5
  }
}

function Read-Env {
  $values = @{}
  foreach ($line in Get-Content $EnvFile) { if ($line -match '^([A-Z_]+)=(.*)$') { $values[$Matches[1]] = $Matches[2] } }
  return $values
}

function Set-EnvValue([string]$key, [string]$value) {
  $lines = @(Get-Content $EnvFile | Where-Object { $_ -notmatch "^$key=" }) + "$key=$value"
  [IO.File]::WriteAllLines($EnvFile, [string[]]$lines)
}

function Get-LatestVersion {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  return (Invoke-RestMethod "https://api.github.com/repos/yonathanth/web-gym/releases/latest" -UseBasicParsing).tag_name.TrimStart("v")
}

function Get-Images([string]$version) {
  if ($version -like "local*") { return }
  foreach ($image in "${Api}:$version", "${Web}:$version") {
    & docker pull $image | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Couldn't download $image. Check the internet connection and try again. Nothing was changed." }
  }
}

function Copy-DeployFiles([string]$version) {
  $id = (& docker create "${Api}:$version").Trim()
  try {
    if ((Quiet { docker cp "${id}:/deploy/." $Root }) -ne 0) { throw "Couldn't unpack the server files." }
  } finally { Quiet { docker rm $id } | Out-Null }
}

function Get-Site {
  $values = Read-Env
  $port = $(if ($values["HTTPS_PORT"] -and $values["HTTPS_PORT"] -ne "443") { ":$($values['HTTPS_PORT'])" })
  return "https://$($values['SERVER_ADDRESS'])$port"
}

function Wait-Healthy([int]$seconds = 240) {
  $site = Get-Site
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    if ((Quiet { curl.exe -sfk --max-time 5 "$site/api/health" }) -eq 0 -and (Quiet { curl.exe -sfk --max-time 5 "$site/login" }) -eq 0) { return $true }
    Start-Sleep -Seconds 3
  }
  return $false
}
