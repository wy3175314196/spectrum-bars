import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * 滚动日志。
 *
 * 目的：打包后没有控制台，用户遇到问题只能描述现象，无法提供证据。
 * 把启动期与运行期的关键信息落到文件里，出问题直接让对方把文件发来。
 *
 * 滚动策略：单个文件上限 2MB，写满就改名成 .1/.2，最多保留 3 个历史文件。
 * 桌面部件会连续挂几天，不滚动的话日志会无限增长。
 */
const MAX_BYTES = 2 * 1024 * 1024
const KEEP_FILES = 3

let logDir: string | null = null
let currentFile: string | null = null
let currentSize = 0
let enabled = false

/** 日志目录：userData/logs，用户能直接找到 */
export function logsDir(): string {
  if (logDir) return logDir
  const dir = join(app.getPath('userData'), 'logs')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  logDir = dir
  return dir
}

export function currentLogPath(): string {
  if (!currentFile) initLogs()
  return currentFile as string
}

/**
 * 初始化。默认开启——用户不会主动开 debug，
 * 而出问题时往往已经错过了现场，所以常态就记录。
 */
export function initLogs(): void {
  const dir = logsDir()
  currentFile = join(dir, 'spectrum.log')
  try {
    currentSize = existsSync(currentFile) ? statSync(currentFile).size : 0
  } catch {
    currentSize = 0
  }
  enabled = true
}

/** 写一行；超过上限先滚动 */
export function logLine(scope: string, message: string): void {
  if (!enabled || !currentFile) return
  const line = `${new Date().toISOString()} [${scope}] ${message}\n`
  try {
    if (currentSize + line.length > MAX_BYTES) rotate()
    appendFileSync(currentFile, line, 'utf8')
    currentSize += line.length
  } catch {
    // 日志失败绝不能影响主流程
  }
}

function rotate(): void {
  if (!currentFile) return
  const dir = logsDir()
  try {
    // 丢掉最老的一份，其余依次后移
    const oldest = join(dir, `spectrum.${KEEP_FILES}.log`)
    if (existsSync(oldest)) unlinkSync(oldest)
    for (let i = KEEP_FILES - 1; i >= 1; i--) {
      const from = join(dir, `spectrum.${i}.log`)
      if (!existsSync(from)) continue
      renameSync(from, join(dir, `spectrum.${i + 1}.log`))
    }
    if (existsSync(currentFile)) renameSync(currentFile, join(dir, 'spectrum.1.log'))
  } catch {
    // 滚动失败就继续往当前文件追加
  }
  try {
    currentSize = existsSync(currentFile) ? statSync(currentFile).size : 0
  } catch {
    currentSize = 0
  }
}

/** 现有日志文件列表，设置面板用来展示 */
export function listLogs(): string[] {
  try {
    return readdirSync(logsDir())
      .filter(n => n.endsWith('.log'))
      .sort()
  } catch {
    return []
  }
}

/**
 * 接管主进程的 console，让所有日志同时进文件。
 *
 * 只包一层，不改调用点：现有几十处 console.info/warn 全部自动落盘。
 */
export function teeConsole(): void {
  const wrap = (level: 'info' | 'warn' | 'error', original: (...args: unknown[]) => void) => {
    return (...args: unknown[]): void => {
      original(...args)
      logLine(level, args.map(a => (typeof a === 'string' ? a : safeStringify(a))).join(' '))
    }
  }
  console.info = wrap('info', console.info.bind(console))
  console.warn = wrap('warn', console.warn.bind(console))
  console.error = wrap('error', console.error.bind(console))
}

/**
 * 把渲染进程的 console 接进同一份日志。
 *
 * 定位问题最需要的其实是渲染侧的信息（帧率、粒子数、歌词匹配结果），
 * 但它们只存在于渲染进程的控制台里，打包后根本看不到。
 * Electron 暴露了 console-message 事件，这里转存一份。
 */
export function attachRendererConsole(contents: {
  on: (event: 'console-message', listener: (...args: unknown[]) => void) => void
}): void {
  contents.on('console-message', (...args: unknown[]) => {
    // Electron 新旧签名不同：旧版 (event, level, message, line, source)，
    // 新版 (event, details)。两种都兼容，避免升级后日志静默失效。
    let level = 'info'
    let message = ''
    const second = args[1]
    if (second && typeof second === 'object' && 'message' in (second as Record<string, unknown>)) {
      const d = second as { level?: string; message?: string }
      level = d.level ?? 'info'
      message = d.message ?? ''
    } else {
      level = typeof second === 'string' ? second : 'info'
      message = typeof args[2] === 'string' ? args[2] : ''
    }
    if (!message) return
    logLine('renderer', `[${level}] ${message}`)
  })
}

function safeStringify(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}
