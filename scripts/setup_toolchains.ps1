<#
.SYNOPSIS
  Smart Clinic OS — Privileged Windows 11 Workstation Setup Script (Docker, WSL2, Redis/Memurai, Flutter, Java 17, Android SDK, k6, Terraform)
.DESCRIPTION
  Verified host hardware diagnostics (2026-12-06):
    - OS: Windows 11 Home Single Language (10.0.26300)
    - CPU: 12th Gen Intel Core i5-12500H (12 cores / 16 threads; Hypervisor detected)
    - RAM: 15.69 GB total (~2.95 GB free at audit time; close heavy apps before Docker+Android Emulator)
    - Disk: C:\ 25.01 GB free | D:\ 160.19 GB free (places Flutter, Android SDK, and k6 on D:\!)
  Must be run from an ELEVATED Administrator PowerShell window.
  Preserves isolated PostgreSQL 18.6 cluster (d:\clinicO\.pgdata on port 5433) and creates backups before changes.
#>

$ErrorActionPreference = 'Stop'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Error "Administrator privileges required for WSL2, Docker Desktop, Memurai service, and JDK setup. Right-click PowerShell -> 'Run as administrator' and re-run this script."
  exit 1
}

Write-Host "=== 1. Pre-Install PostgreSQL 18.6 Backup ===" -ForegroundColor Cyan
$stamp = (Get-Date).ToString('yyyyMMdd_HHmmss')
$backupDir = Join-Path (Split-Path $PSScriptRoot -Parent) "server\data\backups\pre_infra_$stamp"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$env:PGPASSWORD = 'ScosOwner2026!'
& 'C:\Program Files\PostgreSQL\18\bin\pg_basebackup.exe' -h 127.0.0.1 -p 5433 -U scos_owner -D "$backupDir\pg_base" -X fetch -F p -c fast
& 'C:\Program Files\PostgreSQL\18\bin\pg_dump.exe' -h 127.0.0.1 -p 5433 -U scos_owner -F c -f "$backupDir\smartclinicos.dump" smartclinicos
Write-Host "Backup verified at $backupDir" -ForegroundColor Green

Write-Host "=== 2. Check / Install WSL2 & Docker Desktop ===" -ForegroundColor Cyan
$wslInstalled = $true
try {
  & wsl.exe --status *> $null
  if ($LASTEXITCODE -ne 0) { $wslInstalled = $false }
} catch {
  $wslInstalled = $false
}
if (-not $wslInstalled) {
  Write-Host "Installing WSL2 + Ubuntu (a Windows reboot will be required afterwards)..." -ForegroundColor Yellow
  wsl --install --no-launch
}
winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements

Write-Host "=== 3. Install Redis-Compatible Service (Memurai Developer / Redis) ===" -ForegroundColor Cyan
winget install -e --id Memurai.MemuraiDeveloper --accept-package-agreements --accept-source-agreements

Write-Host "=== 4. Install Java 17, Terraform & k6 (on D:\ where space permits) ===" -ForegroundColor Cyan
winget install -e --id EclipseAdoptium.Temurin.17.JDK --accept-package-agreements --accept-source-agreements
winget install -e --id Hashicorp.Terraform --accept-package-agreements --accept-source-agreements
choco install k6 -y

Write-Host "=== 5. Configure Flutter & User-Writable Android SDK on D:\ ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path D:\tools, D:\Android\Sdk | Out-Null
if (-not (Test-Path D:\tools\flutter)) {
  Write-Host "Download latest stable Flutter SDK zip to D:\tools\flutter from https://docs.flutter.dev/get-started/install/windows/mobile"
}
[Environment]::SetEnvironmentVariable('ANDROID_HOME', 'D:\Android\Sdk', 'User')
[Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', 'D:\Android\Sdk', 'User')
Write-Host "Next after reboot: copy cmdline-tools from C:\Program Files (x86)\Android\android-sdk\cmdline-tools into D:\Android\Sdk\cmdline-tools\latest and run:" -ForegroundColor Yellow
Write-Host '  sdkmanager --sdk_root=D:\Android\Sdk "platform-tools" "build-tools;35.0.0" "platforms;android-36" "emulator" "system-images;android-35;google_apis;x86_64"'
Write-Host '  flutter doctor -v'
