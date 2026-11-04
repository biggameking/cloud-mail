# ============================================================================
# Clash Party / Mihomo Party 连接风暴防护 —— 一键检测与修复 (Windows)
# 用法:  右键"使用 PowerShell 运行"，或:  powershell -ExecutionPolicy Bypass -File fix-windows.ps1
# 幂等:  可重复执行; 已安装时会刷新 storm-guard.js 但不会重复注册。
# ============================================================================
$ErrorActionPreference = 'Stop'
$ts = Get-Date -Format 'yyyyMMdd-HHmmss'
$guardSrc = Join-Path $PSScriptRoot '..\overrides\storm-guard.js'

# ---- 1. 定位数据目录 ----
$candidates = @(
  (Join-Path $env:APPDATA 'mihomo-party'),
  (Join-Path $env:APPDATA 'clash-party'),
  (Join-Path $env:LOCALAPPDATA 'mihomo-party')
)
$data = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $data) { Write-Host '[x] 未找到 Clash Party / Mihomo Party 数据目录'; exit 1 }
Write-Host "[i] 数据目录: $data"

# ---- 2. 备份 ----
$bk = Join-Path $data "backup-storm-guard-$ts"
New-Item -ItemType Directory -Force -Path $bk | Out-Null
foreach ($f in @('override\override.yaml','override.yaml','config.yaml','profile.yaml')) {
  $p = Join-Path $data $f
  if (Test-Path $p) { Copy-Item $p (Join-Path $bk (Split-Path $f -Leaf)) }
}
Write-Host "[i] 已备份到: $bk"

# ---- 3. 写入覆写脚本 ----
if (-not (Test-Path $guardSrc)) { Write-Host "[x] 找不到 $guardSrc"; exit 1 }
New-Item -ItemType Directory -Force -Path (Join-Path $data 'override') | Out-Null
$guardDst = Join-Path $data 'override\storm-guard.js'
Copy-Item $guardSrc $guardDst -Force
if (Get-Command node -ErrorAction SilentlyContinue) {
  node --check $guardDst
  if ($LASTEXITCODE -ne 0) { Write-Host '[x] 语法校验失败，已中止'; exit 1 }
  Write-Host '[ok] 覆写脚本语法校验通过'
}

# ---- 4. 注册为全局覆写 ----
$oy = Join-Path $data 'override\override.yaml'
if ((Test-Path $oy) -and (Select-String -Path $oy -Pattern 'name: storm-guard' -Quiet)) {
  Write-Host '[i] storm-guard 已注册过，跳过注册'
} else {
  $id = -join ((1..12) | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) })
  if (-not (Test-Path $oy)) { Set-Content -Path $oy -Value 'items:' -Encoding UTF8 }
  $epochMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  Add-Content -Path $oy -Encoding UTF8 -Value @"
  - id: $id
    name: storm-guard
    type: local
    ext: js
    global: true
    updated: $epochMs
"@
  Write-Host "[ok] 已注册为全局覆写 (id=$id)"
}

# ---- 5. 关闭订阅自动更新 ----
$cfg = Join-Path $data 'config.yaml'
if (Test-Path $cfg) {
  (Get-Content $cfg -Raw) -replace '(?m)^autoUpdateProfileOnStart: true', 'autoUpdateProfileOnStart: false' |
    Set-Content $cfg -Encoding UTF8
  Write-Host '[ok] 启动时更新订阅已关闭'
}
$pf = Join-Path $data 'profile.yaml'
if (Test-Path $pf) {
  $raw = Get-Content $pf -Raw
  $n = ([regex]::Matches($raw, 'autoUpdate: true')).Count
  if ($n -gt 0) {
    Set-Content $pf -Encoding UTF8 -Value ($raw -replace 'autoUpdate: true', 'autoUpdate: false')
    Write-Host "[ok] 已关闭 $n 个订阅的自动更新"
  } else { Write-Host '[i] 订阅自动更新本就全关' }
}

# ---- 6. 收尾提示 ----
Write-Host ''
Write-Host '=============================================================='
Write-Host '[完成] 请重启 Clash Party / Mihomo Party（或重启内核）使配置生效。'
Write-Host '验收: 运行配置中所有 url-test/fallback/load-balance 组应为'
Write-Host '      interval: 0 / timeout: 5000 / max-failed-times: 5'
Write-Host "回滚: 恢复 $bk 下的备份并删除 override\storm-guard.js"
Write-Host '=============================================================='
