@echo off
cd /d "%~dp0"
set "PV_PORT=8765"
if exist config.json (
  for /f %%p in ('powershell -NoProfile -Command "try{(Get-Content -Raw config.json | ConvertFrom-Json).port}catch{}"') do set "PV_PORT=%%p"
)
set "PV_UP="
for /f %%r in ('powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PV_PORT%/ -TimeoutSec 2).StatusCode}catch{}"') do set "PV_UP=%%r"
if not defined PV_UP (
  where pythonw >nul 2>&1 && (start "" pythonw server.pyw) || (start "" pyw server.pyw)
  timeout /t 2 /nobreak >nul
)
start "" "http://127.0.0.1:%PV_PORT%/"
exit
