@echo off
title Jarvis Assistant
echo ===================================================
echo             JARVIS AI SYSTEM INITIALIZATION
echo ===================================================
echo.

:: 1. Start Control Center Dashboard on port 8000
netstat -ano | findstr /R /C:":8000 .*LISTENING" >nul
if %errorlevel% neq 0 (
    echo [SYSTEM]: Starting JARVIS Control Center Dashboard on port 8000...
    start /b python "%~dp0dashboard_server.py"
) else (
    echo [SYSTEM]: Control Center Dashboard is already running on port 8000.
)

:: 2. Start Orion OS WhatsApp Bot & Remote Executive Engine
netstat -ano | findstr /R /C:":3030 .*LISTENING" >nul
if %errorlevel% neq 0 (
    echo [SYSTEM]: Starting Orion OS WhatsApp Bot Engine...
    start "Shubdeep Labs - WhatsApp AI Bot" cmd /c "%~dp0start_whatsapp_bot.bat"
) else (
    echo [SYSTEM]: WhatsApp Bot Engine is already running on port 3030.
)

:: 2b. Start Voice Clone TTS Server on port 8002 (if venv exists)
if exist "%~dp0voice_clone\.venv\Scripts\python.exe" (
    netstat -ano | findstr /R /C:":8002 .*LISTENING" >nul
    if %errorlevel% neq 0 (
        echo [SYSTEM]: Starting Orion Voice Clone TTS Server on port 8002...
        start /b "" "%~dp0voice_clone\.venv\Scripts\python.exe" "%~dp0voice_clone\tts_server.py"
    )
)

:: 3. Start Jarvis AI OS interface
echo [SYSTEM]: Initializing Jarvis AI OS interface...
python "%~dp0main.py"
if %errorlevel% neq 0 (
    echo.
    echo [ERROR]: Failed to start Jarvis. Please ensure Python is installed and configured in PATH.
    pause
)

