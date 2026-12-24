@echo off
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing Node dependencies...
  call npm install --no-audit --no-fund
)

if not exist "assets\lang\eng.traineddata.gz" (
  echo Installing requisites: OCR language data and Poppler...
  powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\setup.ps1"
)

echo Starting Tally OCR Desk on http://localhost:4173
start "Tally OCR Desk" http://localhost:4173
call npm start
pause
