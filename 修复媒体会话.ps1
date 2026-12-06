#Requires -RunAsAdministrator
<#
  修复 Windows 媒体会话（SMTC）无响应

  症状：
    频谱条显示「系统媒体服务无响应」，拿不到正在播放的歌名与进度。
    其他播放器（如音乐播放器的媒体控制、音量面板的曲目信息）也可能异常。

  原因：
    SMTC 的 RequestAsync 需要经由各媒体应用进程中转。
    只要有一个进程占着会话端点却不响应，这个调用就会永久挂起
    （实测 20 秒仍不返回，且不抛异常）。
    此时本机其他 WinRT 异步调用（例如读取文件夹）仍然正常，
    所以这不是程序缺陷，而是系统媒体子系统卡住了。

  用法：
    右键此文件 → 使用 PowerShell 运行（需管理员），
    或在管理员 PowerShell 中执行：
      powershell -ExecutionPolicy Bypass -File 修复媒体会话.ps1

  修复顺序由轻到重，任一步成功后会自动停止。
#>

$ErrorActionPreference = 'Continue'

function Test-Smtc {
  $script = @'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$gen = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$op = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()
$task = $gen.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]).Invoke($null, @($op))
if (-not $task.Wait(6000)) { Write-Output 'TIMEOUT'; exit }
if ($task.IsFaulted) { Write-Output 'FAULTED'; exit }
$mgr = $task.Result
$count = @($mgr.GetSessions()).Count
Write-Output "OK:$count"
'@
  $tmp = Join-Path $env:TEMP 'smtc-check.ps1'
  Set-Content -Path $tmp -Value $script -Encoding UTF8
  $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $tmp 2>&1 | Select-Object -Last 1
  Remove-Item $tmp -ErrorAction SilentlyContinue
  return "$out"
}

Write-Host '=== 步骤 1/4：检测当前状态 ===' -ForegroundColor Cyan
$state = Test-Smtc
Write-Host "SMTC 状态：$state"
if ($state -like 'OK*') {
  Write-Host '媒体会话正常，无需修复。' -ForegroundColor Green
  exit 0
}

Write-Host ''
Write-Host '=== 步骤 2/4：重启音频服务 ===' -ForegroundColor Cyan
foreach ($svc in @('Audiosrv', 'AudioEndpointBuilder')) {
  try {
    Restart-Service -Name $svc -Force -ErrorAction Stop
    Write-Host "  $svc 已重启" -ForegroundColor Green
  } catch {
    Write-Host "  $svc 重启失败：$($_.Exception.Message)" -ForegroundColor Yellow
  }
}
Start-Sleep -Seconds 3
$state = Test-Smtc
Write-Host "SMTC 状态：$state"
if ($state -like 'OK*') {
  Write-Host ''
  Write-Host '修复成功。' -ForegroundColor Green
  exit 0
}

Write-Host ''
Write-Host '=== 步骤 3/4：重启 RuntimeBroker ===' -ForegroundColor Cyan
$brokers = Get-Process RuntimeBroker -ErrorAction SilentlyContinue
if ($brokers) {
  Write-Host "  结束 $($brokers.Count) 个 RuntimeBroker（系统会自动重启它们）"
  $brokers | Stop-Process -Force -ErrorAction SilentlyContinue
} else {
  Write-Host '  没有找到 RuntimeBroker'
}
Start-Sleep -Seconds 4
$state = Test-Smtc
Write-Host "SMTC 状态：$state"
if ($state -like 'OK*') {
  Write-Host ''
  Write-Host '修复成功。' -ForegroundColor Green
  exit 0
}

Write-Host ''
Write-Host '=== 步骤 4/4：重启资源管理器 ===' -ForegroundColor Cyan
Write-Host '  这一步会让任务栏短暂消失再恢复，属于正常现象。'
Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 4
$state = Test-Smtc
Write-Host "SMTC 状态：$state"
if ($state -like 'OK*') {
  Write-Host ''
  Write-Host '修复成功。' -ForegroundColor Green
  exit 0
}

Write-Host ''
Write-Host '以上步骤都没能恢复。' -ForegroundColor Red
Write-Host '请重启电脑 —— 这是让 SMTC 子系统重新初始化的唯一可靠办法。' -ForegroundColor Yellow
Write-Host ''
Write-Host '补充说明：频谱条本身已经做了容错——' -ForegroundColor Gray
Write-Host '  SMTC 不可用时会用音频能量驱动歌词，' -ForegroundColor Gray
Write-Host '  只要在「设置 → 歌词」里手动指定一个 .lrc 文件，' -ForegroundColor Gray
Write-Host '  播放音乐时歌词照样可以滚动。' -ForegroundColor Gray
