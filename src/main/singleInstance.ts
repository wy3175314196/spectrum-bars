import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'

/**
 * 单实例锁的健壮性处理。
 *
 * 背景：进程被强杀或崩溃时，锁可能残留。下一次启动 `requestSingleInstanceLock()`
 * 仍返回 false，程序静默退出——用户看到的是"双击没反应"。
 * 实测就踩过：上一轮测试残留了 6 个进程，开发版一启动就退出。
 *
 * 判据：拿到锁失败 ≠ 真有实例在跑。
 * 如果真有实例，它会立刻收到 second-instance 事件；
 * 如果等一小段时间没有收到，说明锁是僵死的。
 */

/** 等待既有实例回应的时长。真实例通常几十毫秒内就响应 */
const PROBE_MS = 800

/**
 * 探测锁是否僵死。
 * 调用方需先确保已注册 second-instance 监听，并在回调里置位 gotSecondInstance。
 * @returns true 表示锁是僵死的（可以清理后重试）
 */
export async function isLockStale(gotSecondInstance: () => boolean): Promise<boolean> {
  if (gotSecondInstance()) return false
  await delay(PROBE_MS)
  return !gotSecondInstance()
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * 清理僵死的同名进程。
 *
 * 关键点：**开发版和便携版共用同一个 userData**，因此它们争的是同一把锁。
 * 只按当前进程的可执行路径匹配（dev 下是 electron.exe）永远找不到残留的
 * 便携版 SpectrumBars.exe，锁就一直僵死；反过来按 electron.exe 名字杀又会
 * 误伤同机其它 Electron 应用。
 *
 * 所以分两种匹配：
 *   - 通用名（electron.exe）：必须可执行路径完全相同才杀，避免误伤
 *   - 产品名（SpectrumBars.exe 等）：按镜像名匹配即可，那是本项目专属的
 */
export function killStaleInstances(): { killed: number; error: string | null } {
  const selfPid = process.pid
  const selfExe = process.execPath
  const selfName = basename(selfExe)
  const productNames = ['SpectrumBars.exe', 'spectrum-bars.exe']
  try {
    if (process.platform === 'win32') {
      const q = (s: string): string => s.replace(/'/g, "''")
      // 只按镜像名过滤，具体判定放到 Where-Object 里，避免拉全量进程再比对路径
      const nameFilter = [selfName, ...productNames].map(n => `Name='${q(n)}'`).join(' OR ')
      // 注意：这里拼的是 PowerShell 表达式，逻辑或必须写 `-or`。
      // 之前误用了 WQL 风格的 `OR`，整段脚本语法错误，
      // 导致"清理残留进程"从来没成功过，僵死锁时程序起不来。
      const pathsFilter = productNames.map(n => `$_.Name -eq '${q(n)}'`).join(' -or ')
      const script =
        `Get-CimInstance Win32_Process -Filter "${nameFilter}" | ` +
        `Where-Object { $_.ProcessId -ne ${selfPid} -and (` +
        `($_.ExecutablePath -eq '${q(selfExe)}') -or (${pathsFilter})` +
        `) } | ` +
        `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`
      const out = execFileSync('powershell', ['-NoProfile', '-Command', script], {
        encoding: 'utf8',
        timeout: 8000,
        windowsHide: true
      })
      const killed = out
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => /^\d+$/.test(l)).length
      return { killed, error: null }
    }
    execFileSync('pkill', ['-f', selfExe], { timeout: 4000 })
    return { killed: 1, error: null }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { killed: 0, error: message }
  }
}
