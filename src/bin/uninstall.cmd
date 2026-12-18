@echo off
rem Removes Spot from this PC. It only ever deletes the program's own files
rem in the folder this script is in, never the folder's other contents.
rem The program file is "Spot.exe" ("Mawa Ahenawada.exe" or "MA Servers.exe"
rem in older versions).
title Uninstall Spot
set "DIR=%~dp0"
if not exist "%DIR%Spot.exe" if not exist "%DIR%Mawa Ahenawada.exe" if not exist "%DIR%MA Servers.exe" (
  echo Spot is not in this folder, so there is nothing to remove.
  pause
  exit /b 1
)
echo This removes Spot and its shortcuts from this PC.
echo.
choice /M "Uninstall Spot"
if errorlevel 2 exit /b 0
echo.
echo Your server data is in the "data" folder: accounts, messages, uploaded files.
choice /M "Delete the server data too"
if errorlevel 2 goto keepdata

call :stop
call :shortcuts
cd /d "%TEMP%"
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & del /q "%DIR%Spot.exe" "%DIR%Mawa Ahenawada.exe" "%DIR%MA Servers.exe" & rmdir /s /q "%DIR%data" & del /q "%DIR%Uninstall.cmd" & rmdir "%DIR%.""
echo Removed Spot and its data.
goto done

:keepdata
call :stop
call :shortcuts
cd /d "%TEMP%"
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & del /q "%DIR%Spot.exe" "%DIR%Mawa Ahenawada.exe" "%DIR%MA Servers.exe" & del /q "%DIR%Uninstall.cmd""
echo Removed Spot. Your data was kept in:
echo   "%DIR%data"

:done
ping -n 2 127.0.0.1 >nul
exit /b 0

:stop
rem Only copies started from this folder: other programs may also be called Spot.
powershell -NoProfile -Command "$d = $env:DIR; Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue"
exit /b 0

:shortcuts
rem Invite links (spot://) stop opening Spot. Test runs (MA_SHORTCUT_DIR) leave it alone.
if not defined MA_SHORTCUT_DIR reg delete "HKCU\Software\Classes\spot" /f >nul 2>&1
powershell -NoProfile -Command "$d = if ($env:MA_SHORTCUT_DIR) { @($env:MA_SHORTCUT_DIR) } else { @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) }; foreach ($x in $d) { foreach ($n in @('Spot.lnk', 'Mawa Ahenawada.lnk', 'MA Servers.lnk')) { Remove-Item -LiteralPath (Join-Path $x $n) -ErrorAction SilentlyContinue } }"
exit /b 0
