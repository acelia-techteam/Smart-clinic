# Smart Clinic OS Local Startup Script (Non-Conflicting Ports: 3050 Web, 5050 API, 5433 PG18)
$pgBin = "C:\Program Files\PostgreSQL\18\bin\postgres.exe"
$pgData = Join-Path $PSScriptRoot ".pgdata"
$pgListening = (Get-NetTCPConnection -LocalPort 5433 -ErrorAction SilentlyContinue)
if (-not $pgListening -and (Test-Path $pgBin) -and (Test-Path $pgData)) {
  Write-Host "Starting isolated PostgreSQL 18 on port 5433..."
  if (Test-Path "$pgData\postmaster.pid") { Remove-Item "$pgData\postmaster.pid" -Force }
  Start-Process -FilePath $pgBin -ArgumentList "-D", $pgData -WindowStyle Hidden
  Start-Sleep -Seconds 2
}

Write-Host "Starting Smart Clinic OS Backend API on http://localhost:5050 ..."
$api = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "set PORT=5050&& set FRONTEND_URL=http://localhost:3050&& node src/server.js" -WorkingDirectory (Join-Path $PSScriptRoot "server") -PassThru
Write-Host "Starting Smart Clinic OS Web Frontend on http://localhost:3050 ..."
$web = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "set NEXT_PUBLIC_DEMO_MODE=true&& set NEXT_PUBLIC_API_URL=http://localhost:5050/api/v1&& set NEXT_PUBLIC_SOCKET_URL=http://localhost:5050&& pnpm exec next start -p 3050" -WorkingDirectory (Join-Path $PSScriptRoot "web") -PassThru
Write-Host "Smart Clinic OS running -> Web: http://localhost:3050 | API: http://localhost:5050/api/v1/health | PG18: 5433"
Write-Host "Press Ctrl+C or close windows to stop PIDs $($api.Id), $($web.Id)."
