@echo off
rem Keeps the production server running: starts it, and starts it again 10 seconds after it stops or crashes.
rem Started at boot by the "SMF Truck Scale Server" scheduled task (see scripts\setup-autostart.ps1).
rem Output is written to logs\server.log. Sign-in cookie settings come from .env.local (see .env.example).
cd /d "%~dp0"
set "NODE_ENV=production"
set "NEXT_TELEMETRY_DISABLED=1"
if not exist "logs" mkdir "logs"
if not exist ".next\BUILD_ID" (
  echo [%date% %time%] No build found in .next - cannot start. >> "logs\server.log"
  exit /b 1
)

:loop
if exist "logs\server.log" for %%F in ("logs\server.log") do if %%~zF GTR 5000000 move /y "logs\server.log" "logs\server.old.log" >nul
echo [%date% %time%] Starting server on port 3001 >> "logs\server.log"
node node_modules\next\dist\bin\next start --port 3001 >> "logs\server.log" 2>&1
echo [%date% %time%] Server stopped (exit code %errorlevel%). Restarting in 10 seconds. >> "logs\server.log"
ping -n 11 127.0.0.1 >nul
goto :loop
