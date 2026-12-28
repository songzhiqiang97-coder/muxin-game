$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$src = Join-Path $PSScriptRoot "Game2TunerApp.cs"
$out = Resolve-Path (Join-Path $PSScriptRoot "..\..") | ForEach-Object { Join-Path $_.Path "末日孤村数值修改器.exe" }

& $csc /nologo /target:winexe /optimize+ /out:"$out" `
  /r:System.Windows.Forms.dll `
  /r:System.Drawing.dll `
  /r:System.Web.Extensions.dll `
  "$src"

if ($LASTEXITCODE -ne 0) {
  Write-Error "编译失败"
  exit 1
}
Write-Host "编译成功: $out"
Get-Item "$out" | Select-Object Name, Length, LastWriteTime
