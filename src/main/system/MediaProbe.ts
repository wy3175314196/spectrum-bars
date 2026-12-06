import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'

/**
 * 常驻的媒体探测进程。
 *
 * 为什么不再"每次轮询起一个 PowerShell"：
 * 起进程本身要 200–300ms，加上脚本里 WinRT 的初始化，一次探测接近半秒。
 * 换歌时用户要等一两秒才看到歌名更新，同时每秒一个进程对 CPU 也不友好。
 *
 * 改成常驻进程：脚本内部 while 循环，每 intervalMs 输出一行 JSON。
 * 进程只在启动时付一次初始化代价，之后每次探测只是复制一次数据。
 */

/** 单行输出超时：超过这个时间没有任何输出就认为进程卡死，杀掉重启 */
const STALL_MS = 10000
const RESTART_DELAY_MS = 1500
/**
 * 循环探测脚本。
 *
 * 注意：这是**长时间运行的脚本**，任何一次迭代抛异常都不能让整个循环退出，
 * 否则一次瞬时的系统错误会导致探测永久停止。
 */
function buildLoopScript(intervalMs: number): string {
  return `
$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($op, $type) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(800)) { return $null }
  if ($task.IsFaulted -or -not $task.IsCompleted) { return $null }
  return $task.Result
}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]

# 管理器只创建一次并复用。
#
# RequestAsync 在 SMTC 服务异常时会**永远不返回**（实测 8 秒仍未完成）。
# 如果每轮轮询都重新请求，就等于每次都在等一个不会来的结果，
# 轮询周期被拖成 800ms+，而且永远检测不到任何会话。
# 缓存住成功的那一个；失败时退避若干秒再试，服务恢复后能自动接上。
$mgr = $null
$retryAt = 0

while ($true) {
  try {
    if (-not $mgr -and [Environment]::TickCount -ge $retryAt) {
      $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
      if (-not $mgr) { $retryAt = [Environment]::TickCount + 5000 }
    }
    if (-not $mgr) {
      Write-Output '{"active":false,"smtc":"unavailable"}'
      [Console]::Out.Flush()
      Start-Sleep -Milliseconds ${intervalMs}
      continue
    }

    # 遍历全部会话，优先挑「正在播放」的那个。
    #
    # 不能只用 GetCurrentSession()：它的含义是「系统认为的当前会话」。
    # 多个播放器同时存在时，它可能停在已经暂停的那个上，
    # 也可能被刚打开但没播放的应用抢占。
    # 用户开着媒体播放器听歌、程序却显示「未检测到」，就是这个原因。
    $sessions = @()
    if ($mgr) { $sessions = @($mgr.GetSessions()) }

    $s = $null
    foreach ($cand in $sessions) {
      $ci = $cand.GetPlaybackInfo()
      if ([string]$ci.PlaybackStatus -eq 'Playing') { $s = $cand; break }
    }
    # 没有正在播放的，退回系统当前会话，至少还能显示歌名
    if (-not $s -and $mgr) { $s = $mgr.GetCurrentSession() }

    if ($s) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $tl = $s.GetTimelineProperties()
      $info = $s.GetPlaybackInfo()
      $obj = [ordered]@{
        active = $true
        title = if ($p) { $p.Title } else { '' }
        artist = if ($p) { $p.Artist } else { '' }
        positionMs = [math]::Round($tl.Position.TotalMilliseconds)
        durationMs = [math]::Round($tl.EndTime.TotalMilliseconds)
        status = [string]$info.PlaybackStatus
        source = [string]$s.SourceAppUserModelId
        sessions = $sessions.Count
      }
      Write-Output ($obj | ConvertTo-Json -Compress)
    } else {
      Write-Output ('{"active":false,"sessions":' + $sessions.Count + '}')
    }
  } catch {
    Write-Output '{"active":false}'
  }
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds ${intervalMs}
}
`
}

export interface MediaProbeHandlers {
  /** 每收到一行输出调用一次 */
  onLine: (line: string) => void
  /** 连续重启失败时回调，调用方应回退到"每次起进程"的老路径 */
  onGiveUp?: (reason: string) => void
}

export class MediaProbe {
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private stallTimer: ReturnType<typeof setTimeout> | null = null
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  private failures = 0
  private stopped = false

  constructor(
    private readonly handlers: MediaProbeHandlers,
    private readonly intervalMs = 250
  ) {}

  start(): void {
    this.stopped = false
    // 兜底：即使 before-quit 没跑到（例如异常退出路径），
    // 也要在 Node 进程结束时结束子进程，否则会留下一个 powershell.exe。
    if (!MediaProbe.exitHookInstalled) {
      MediaProbe.exitHookInstalled = true
      process.on('exit', () => {
        for (const probe of MediaProbe.instances) probe.killChild()
      })
    }
    MediaProbe.instances.add(this)
    this.spawnOnce()
  }

  private static exitHookInstalled = false
  private static readonly instances = new Set<MediaProbe>()

  /** 只结束子进程，不改状态；供退出钩子调用 */
  private killChild(): void {
    if (!this.child) return
    try {
      this.child.kill()
    } catch {
      // 已经退出
    }
    this.child = null
  }

  stop(): void {
    this.stopped = true
    MediaProbe.instances.delete(this)
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = null
    this.clearStall()
    if (this.child) {
      try {
        this.child.kill()
      } catch {
        // 进程可能已经退出
      }
      this.child = null
    }
  }

  private clearStall(): void {
    if (this.stallTimer) clearTimeout(this.stallTimer)
    this.stallTimer = null
  }

  private armStall(): void {
    this.clearStall()
    this.stallTimer = setTimeout(() => {
      // 卡死：杀掉，交给退出回调重启
      if (this.child) {
        try {
          this.child.kill()
        } catch {
          // 忽略
        }
      }
    }, STALL_MS)
  }

  private spawnOnce(): void {
    if (this.stopped) return
    const script = buildLoopScript(this.intervalMs)
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true }
    )
    this.child = child
    this.buffer = ''
    this.armStall()

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk
      let idx = this.buffer.indexOf('\n')
      while (idx >= 0) {
        const line = this.buffer.slice(0, idx).trim()
        this.buffer = this.buffer.slice(idx + 1)
        if (line) {
          this.failures = 0
          this.armStall()
          this.handlers.onLine(line)
        }
        idx = this.buffer.indexOf('\n')
      }
    })

    // stderr 只是噪音（PowerShell 的警告），丢弃但保持管道不被填满
    child.stderr.on('data', () => {})

    // spawn 失败（例如 powershell.exe 不在 PATH、或被组策略禁用）会以
    // 'error' 事件抛出。不监听就是一个未捕获异常，直接把主进程打挂。
    child.on('error', () => {
      this.clearStall()
      if (this.child === child) this.child = null
      if (this.stopped) return
      this.handlers.onGiveUp?.('无法启动探测进程')
    })

    child.on('exit', () => {
      this.clearStall()
      if (this.child === child) this.child = null
      if (this.stopped) return
      this.failures++
      if (this.failures >= 4) {
        this.handlers.onGiveUp?.('探测进程连续退出')
        return
      }
      this.restartTimer = setTimeout(() => this.spawnOnce(), RESTART_DELAY_MS)
    })
  }
}
