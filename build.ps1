<#
.SYNOPSIS
    Builds the portable Spine -> Frames package.

.DESCRIPTION
    Compiles src/launcher/Launcher.cs with the C# compiler that ships with the
    .NET Framework (no SDK required), assembles dist/SpineToFrames and zips it
    into dist/SpineToFrames-Portable_v<version>.zip.

.PARAMETER Version
    Version stamped into the archive name. Defaults to the version file or the
    current git tag / GITHUB_REF_NAME when running in CI.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build.ps1
#>

[CmdletBinding()]
param(
    [string]$Version,
    [switch]$NoZip
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $root 'dist'
$staging = Join-Path $dist 'SpineToFrames'
$source = Join-Path $root 'src\launcher\Launcher.cs'
$web = Join-Path $root 'src\web'

if (-not $Version) {
    if ($env:GITHUB_REF_NAME -like 'v*') {
        $Version = $env:GITHUB_REF_NAME.Substring(1)
    }
    elseif (Test-Path (Join-Path $root 'VERSION')) {
        $Version = (Get-Content (Join-Path $root 'VERSION') -Raw).Trim()
    }
    else {
        $Version = '1.3.0'
    }
}

Write-Host "Spine -> Frames $Version" -ForegroundColor Cyan
Write-Host "  root    $root"
Write-Host "  output  $dist"

# ---------------------------------------------------------------- toolchain

$compilers = @(
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $compilers | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) {
    throw '找不到 .NET Framework 4.x 编译器 (csc.exe)。Windows 10/11 默认自带，请确认系统未精简 .NET Framework。'
}

if (-not (Test-Path $source)) { throw "找不到启动器源码: $source" }
if (-not (Test-Path (Join-Path $web 'index.html'))) { throw "找不到前端资源: $web" }

# ------------------------------------------------------------------- layout

if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging -Force | Out-Null

$exe = Join-Path $staging 'SpineToFrames.exe'
Write-Host '编译启动器…' -ForegroundColor Yellow
& $csc /nologo /target:exe /platform:anycpu /optimize+ /warn:4 /codepage:65001 `
    "/out:$exe" `
    /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    $source
if ($LASTEXITCODE -ne 0) { throw "编译失败，退出码 $LASTEXITCODE" }

Write-Host '收集资源…' -ForegroundColor Yellow
Copy-Item $web (Join-Path $staging 'web') -Recurse -Force
foreach ($extra in @('LICENSE', 'THIRD-PARTY-NOTICES.md', 'docs\PORTABLE-README.txt')) {
    $file = Join-Path $root $extra
    if (Test-Path $file) { Copy-Item $file (Join-Path $staging (Split-Path $extra -Leaf)) -Force }
}

$size = [math]::Round((Get-ChildItem $staging -Recurse -File | Measure-Object Length -Sum).Sum / 1MB, 2)
Write-Host "  打包体积 $size MB"

# ---------------------------------------------------------------------- zip

if (-not $NoZip) {
    $zip = Join-Path $dist "SpineToFrames-Portable_v$Version.zip"
    if (Test-Path $zip) { Remove-Item $zip -Force }
    Compress-Archive -Path $staging -DestinationPath $zip -CompressionLevel Optimal
    Write-Host "完成 $zip" -ForegroundColor Green
}
else {
    Write-Host "完成 $staging" -ForegroundColor Green
}
