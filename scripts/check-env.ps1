[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = "Stop"

Write-Host "[MDSet Doctor] Checking local toolchain..." -ForegroundColor Cyan

$missing = @()

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    $missing += "dotnet SDK (winget install Microsoft.DotNet.SDK.8)"
} else {
    $sdks = dotnet --list-sdks
    Write-Host ("  [OK] .NET SDKs: " + ($sdks -join ", ")) -ForegroundColor Green
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    $missing += "Node.js 20+ (winget install OpenJS.NodeJS.LTS)"
} else {
    $nodeVer = node -v
    Write-Host ("  [OK] Node.js: " + $nodeVer) -ForegroundColor Green
}

$wv2Machine = Get-ItemProperty -Path "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue
$wv2User = Get-ItemProperty -Path "HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue
if (-not $wv2Machine -and -not $wv2User) {
    $missing += "Microsoft Edge WebView2 Runtime"
} else {
    $pv = if ($wv2Machine) { $wv2Machine.pv } else { $wv2User.pv }
    Write-Host ("  [OK] WebView2 Runtime: " + $pv) -ForegroundColor Green
}

if ($missing.Count -gt 0) {
    Write-Host "[ERROR] Missing required runtime(s):" -ForegroundColor Red
    foreach ($m in $missing) {
        Write-Host ("  - " + $m) -ForegroundColor Yellow
    }
    exit 1
}

$webDir = Join-Path $PSScriptRoot "..\src\mdset-web"
$nodeModules = Join-Path $webDir "node_modules"
if (-not (Test-Path $nodeModules)) {
    Write-Host "[MDSet Doctor] node_modules missing, auto-healing via npm install..." -ForegroundColor Yellow
    Push-Location $webDir
    try {
        npm install --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
}

Write-Host "[MDSet Doctor] Environment ready." -ForegroundColor Green
exit 0
