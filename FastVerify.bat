@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0"

echo [1/4] Pre-flight environment check...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\check-env.ps1"
if errorlevel 1 goto :HALT

echo [2/4] Running MDSet.Core xUnit tests...
dotnet test "%~dp0tests\MDSet.Core.Tests\MDSet.Core.Tests.csproj" --no-restore --nologo -v minimal
if errorlevel 1 goto :HALT

echo [3/4] Incremental build of MDSetStudio.sln...
dotnet build "%~dp0MDSetStudio.sln" --no-restore --nologo -v q
if errorlevel 1 goto :HALT

echo [4/4] Frontend TypeCheck + Vitest Round-Trip Gate...
pushd "%~dp0src\mdset-web"
call npm run typecheck
if errorlevel 1 (
    popd
    goto :HALT
)
call npm test
if errorlevel 1 (
    popd
    goto :HALT
)
popd

echo.
echo [PASS] MDSet Studio FastVerify passed completely!
exit /b 0

:HALT
echo.
echo [FAILED] FastVerify halted with errors. See diagnostics above.
pause
exit /b 1
