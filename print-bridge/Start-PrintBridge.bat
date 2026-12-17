@echo off
title TouchQR Local Print Bridge
echo Starting TouchQR Local Print Bridge on http://127.0.0.1:9101 ...
echo Keep this window open while using 1-click Dual Printer Routing.
echo.
node "%~dp0server.mjs"
pause
