@echo off
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "TARGET_BAT=%~dp0Start-PrintBridge.bat"
set "SHORTCUT_PATH=%STARTUP_DIR%\TouchQR Print Bridge.lnk"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT_PATH%'); $s.TargetPath = '%TARGET_BAT%'; $s.WorkingDirectory = '%~dp0'; $s.WindowStyle = 7; $s.Save()"

if exist "%SHORTCUT_PATH%" (
  echo [OK] TouchQR Print Bridge will now auto-start minimized whenever Windows boots!
  echo Shortcut created at: %SHORTCUT_PATH%
) else (
  echo [ERROR] Could not create Windows Startup shortcut.
)
pause
