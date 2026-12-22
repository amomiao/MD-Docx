@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0"

echo [1/3] Pre-flight environment check...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\check-env.ps1"
if errorlevel 1 goto :HALT

echo [2/3] Building offline Vite bundle into src\MDSet.Desktop\wwwroot...
pushd "%~dp0src\mdset-web"
call npm run build
if errorlevel 1 (
    popd
    goto :HALT
)
popd

echo [3/4] Publishing MDSetStudio Release output to dist\MDSetStudio...
dotnet publish "%~dp0src\MDSet.Desktop\MDSet.Desktop.csproj" -c Release -r win-x64 --self-contained false -o "%~dp0dist\MDSetStudio" --nologo
if errorlevel 1 goto :HALT

echo [4/4] Publishing MDSet.Cli and single-file MDSetLauncher.exe...
dotnet publish "%~dp0src\MDSet.Cli\MDSet.Cli.csproj" -c Release -o "%~dp0dist\MDSetCli" --nologo
if errorlevel 1 goto :HALT
dotnet publish "%~dp0src\MDSet.Launcher\MDSet.Launcher.csproj" -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -p:DebugType=none -o "%~dp0dist\MDSetLauncher" --nologo
if errorlevel 1 goto :HALT
copy /y "%~dp0dist\MDSetLauncher\MDSetLauncher.exe" "%~dp0MDSetLauncher.exe" >nul

echo.
echo [PASS] Release build complete:
echo        - %~dp0MDSetLauncher.exe (File association launcher)
echo        - %~dp0dist\MDSetStudio\MDSetStudio.exe
echo        - %~dp0dist\MDSetCli\mdset.exe
exit /b 0

:HALT
echo.
echo [FAILED] BuildRelease halted with errors. See diagnostics above.
pause
exit /b 1
