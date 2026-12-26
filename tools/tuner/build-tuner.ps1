$ErrorActionPreference = "Stop"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "未找到 Windows .NET 4.x C# 编译器: $csc"
}

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$src = Join-Path $PSScriptRoot "TunerApp.cs"
$outExe = Join-Path $root "遗迹试炼数值修改器.exe"

& $csc /nologo /optimize+ /target:winexe /utf8output `
    /r:System.dll `
    /r:System.Drawing.dll `
    /r:System.Windows.Forms.dll `
    /r:System.Web.Extensions.dll `
    /out:$outExe `
    $src

if ($LASTEXITCODE -ne 0) {
    throw "编译数值修改器失败！"
}

Write-Host "编译成功: $outExe" -ForegroundColor Green
Get-Item $outExe | Select-Object Name, Length, LastWriteTime
