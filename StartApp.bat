@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0"

set "APP_EXE=%~dp0dist\MDSetStudio\MDSetStudio.exe"
if not exist "%APP_EXE%" (
    echo [MDSet Studio] Release binary not found. Building automatically...
    call "%~dp0BuildRelease.bat"
    if errorlevel 1 goto :HALT
)

start "" "%APP_EXE%" %*
exit /b 0

:HALT
echo.
echo [FAILED] Failed to launch MDSet Studio.
pause
exit /b 1
