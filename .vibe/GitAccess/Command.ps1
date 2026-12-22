[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("status", "diff", "file-diff", "blame", "head", "branch", "log", "commit-diff")]
    [string]$Command = "status",
    [ValidateRange(1, 1000)]
    [int]$Repository = 1,
    [string]$Target = "",
    [ValidateRange(1, 100)]
    [int]$Count = 10
)
$ErrorActionPreference = "Stop"
$bin = $env:VIBE_BIN
if ([string]::IsNullOrWhiteSpace($bin)) {
    $bin = [Environment]::GetEnvironmentVariable("VIBE_BIN", "Machine")
}
if ([string]::IsNullOrWhiteSpace($bin)) { throw "VIBE_BIN is not set." }
$entry = Join-Path $bin "vibe-git-access.ps1"
if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { throw "Missing tool: $entry" }
& $entry -Command $Command -Repository $Repository -Target $Target -Count $Count -ProjectDirectory (Split-Path -Parent $PSScriptRoot)
