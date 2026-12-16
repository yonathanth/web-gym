#Requires -RunAsAdministrator
<#
  Run once on each front-desk PC (as administrator) so the browser trusts https://<gym server>.
  Keep webgym-root.crt in the same folder as this script.
#>
$ErrorActionPreference = "Stop"
$crt = Join-Path $PSScriptRoot "webgym-root.crt"
if (-not (Test-Path $crt)) { Write-Host "webgym-root.crt must be next to this script." -ForegroundColor Red; exit 1 }
$cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $crt
if ($cert.Subject -notmatch "Caddy Local Authority") { Write-Host "This is not the Web Gym certificate (subject: $($cert.Subject))." -ForegroundColor Red; exit 1 }
Import-Certificate -FilePath $crt -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
Write-Host "Trusted: $($cert.Subject), fingerprint $($cert.Thumbprint)." -ForegroundColor Green
Write-Host "Compare the fingerprint with the one shown on the server before relying on it. Restart the browser."
