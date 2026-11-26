@echo off
title Orion Mobile Agent - Flutter Companion Launcher
color 0B
cd /d "%~dp0"

echo =================================================================
echo        ORION MOBILE AGENT (FLUTTER) - 1-CLICK LAUNCHER           
echo =================================================================
echo.

python launch_flutter_mobile.py

if %ERRORLEVEL% EQU 0 (
    echo.
    echo =================================================================
    echo  SUCCESS: App is now running live on your mobile phone screen!
    echo =================================================================
    echo.
    pause
    exit /b 0
)

echo.
echo -----------------------------------------------------------------
echo 📱 Troubleshooting tips:
echo    1. Unlock phone screen
echo    2. Unplug and replug the USB cable
echo    3. Enable 'Install via USB' in Developer Options
echo -----------------------------------------------------------------
echo.
pause
