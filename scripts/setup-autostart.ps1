#Requires -RunAsAdministrator
# Run once from an Administrator PowerShell:  powershell -ExecutionPolicy Bypass -File scripts\setup-autostart.ps1
# Registers a Windows task that starts RUN_PRODUCTION.bat when the server boots (no sign-in needed).
# Run it again to replace the task. To remove it:  Unregister-ScheduledTask -TaskName "SMF Truck Scale Server" -Confirm:$false
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$name = "SMF Truck Scale Server"

if (-not (Test-Path "$root\.next\BUILD_ID")) {
  throw "No build found in $root\.next. Install the build first."
}
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js was not found. Install Node.js for all users first." }
# The task runs as SYSTEM, which only sees the machine-wide PATH, not the PATH of a signed-in user.
$machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine") -split ";" | ForEach-Object { $_.TrimEnd("\") }
if ($machinePath -notcontains (Split-Path $node).TrimEnd("\")) {
  throw "node.exe ($node) is not on the system-wide PATH, so a boot task would not find it. Install Node.js for all users (normally C:\Program Files\nodejs) and run this again."
}

$busy = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($busy) {
  Write-Warning "Port 3001 is in use right now (process $($busy.OwningProcess)). Stop that app before starting the task."
}
if (Get-ScheduledTask -TaskName "SMF Truck Scale Autostart" -ErrorAction SilentlyContinue) {
  Write-Warning "The old 'SMF Truck Scale Autostart' task exists. Run REMOVE_AUTO_START.bat so only one copy of the app starts."
}

$action = New-ScheduledTaskAction -Execute "`"$root\RUN_PRODUCTION.bat`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
# Zero means "no time limit"; tasks otherwise stop after 72 hours.
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal `
  -Settings $settings -Description "Starts the SMF Truck Scale server at boot and restarts it if it stops." -Force | Out-Null

Write-Host "Task '$name' is registered. It starts at every boot."
Write-Host "Start it now with:  Start-ScheduledTask -TaskName '$name'"
Write-Host "Log file: $root\logs\server.log"
