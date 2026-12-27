@echo off
cd /d "%~dp0"
if not exist "bin\Clear Launcher.exe" (
    powershell.exe -NoProfile -File ".\build.ps1"
    if errorlevel 1 (pause & exit /b 1)
)
start "" "bin\Clear Launcher.exe"
