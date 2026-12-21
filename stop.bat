@echo off
cd /d "%~dp0"
set "PV_PORT=8765"
if exist config.json (
  for /f %%p in ('powershell -NoProfile -Command "try{(Get-Content -Raw config.json | ConvertFrom-Json).port}catch{}"') do set "PV_PORT=%%p"
)
powershell -NoProfile -Command "try{Invoke-WebRequest -UseBasicParsing -Method Post -Headers @{'X-PV'='1'} http://127.0.0.1:%PV_PORT%/api/shutdown | Out-Null; 'Server stopped.'}catch{'Server is not running.'}"
timeout /t 3 >nul
