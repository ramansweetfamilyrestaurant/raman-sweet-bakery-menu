@echo off
title TouchQR Local Print Bridge
echo Starting TouchQR Local Print Bridge on http://127.0.0.1:9101 ...
echo Auto-restart protection is enabled. Keep this window minimized on your Counter PC.
echo.
:loop
node "%~dp0server.mjs"
echo.
echo [Print Bridge] Stopped unexpectedly. Restarting in 2 seconds...
timeout /t 2 /nobreak >nul
goto loop
