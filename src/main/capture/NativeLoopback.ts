import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { NativeStreamInfo } from '../../shared/ipc'
import type { AudioSourceInfo } from '../../shared/status'

export interface NativeHandlers {
  onPcm: (frames: ArrayBuffer) => void
  onStopped: (reason: string) => void
}

interface SidecarEvent {
  event?: string
  message?: string
  reason?: string
  sampleRate?: number
  channels?: number
  deviceId?: string
  deviceName?: string
}

/** 启动后迟迟等不到 started 事件时判为挂死（设备被独占、音频服务异常） */
const START_TIMEOUT_MS = 5000
/** 关 stdin 后留给侧车自行退出的时间，超时强杀 */
const GRACEFUL_EXIT_MS = 800

/**
 * 一次采集会话的全部状态。
 *
 * 必须按 child 逐个持有：start() 会先停掉旧会话再起新的，而旧子进程的
 * exit / stdout 回调是异步到达的 —— 状态放在实例字段上时，旧回调读到的是
 * 新会话的值，会伪造停止事件、把旧 PCM 灌进新会话，还会吞掉新会话真正的停止。
 */
interface Session {
  child: ChildProcess
  handlers: NativeHandlers
  /** 已请求停止：此后的 exit 不再上报 */
  stopping: boolean
  stoppedReported: boolean
  /** 管道字节流里不足一帧的尾巴 */
  leftover: Buffer
  stderr: string
  startTimer: ReturnType<typeof setTimeout> | null
}

/**
 * 原生 WASAPI loopback 侧车进程的管理：枚举设备、启动/停止采集、把 PCM 转发给渲染进程。
 * 侧车用设备自身的混音格式采集并降混成单声道 float32，从 stdout 送出。
 */
export class NativeLoopback {
  private session: Session | null = null

  constructor() {
    // 主进程异常退出时侧车不会自己走：Windows 不会替我们回收子进程
    process.on('exit', () => {
      const child = this.session?.child
      if (child && child.exitCode === null && child.signalCode === null) child.kill()
    })
  }

  static executablePath(): string | null {
    const candidates = app.isPackaged
      ? [join(process.resourcesPath, 'loopback-capture.exe')]
      : [join(app.getAppPath(), 'sidecar', 'loopback', 'dist', 'loopback-capture.exe')]
    return candidates.find(candidate => existsSync(candidate)) ?? null
  }

  static listDevices(): Promise<AudioSourceInfo[]> {
    const exe = NativeLoopback.executablePath()
    if (!exe) return Promise.resolve([])
    return new Promise(resolve => {
      const child = spawn(exe, ['--list'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      let out = ''
      const timer = setTimeout(() => child.kill(), 5000)
      child.stdout?.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8')
      })
      // stderr 必须消费：没人读的管道写满后子进程会阻塞在写操作上
      child.stderr?.on('data', () => {})
      child.on('error', () => {
        clearTimeout(timer)
        resolve([])
      })
      child.on('exit', () => {
        clearTimeout(timer)
        try {
          const parsed = JSON.parse(out) as {
            devices?: Array<{ id: string; name: string; isDefault: boolean }>
          }
          resolve(
            (parsed.devices ?? []).map(device => ({
              id: device.id,
              label: device.name,
              isDefault: device.isDefault
            }))
          )
        } catch {
          resolve([])
        }
      })
    })
  }

  /** 启动采集；侧车报告 started 时兑现，失败、超时或提前退出时拒绝 */
  start(deviceId: string | null, handlers: NativeHandlers): Promise<NativeStreamInfo> {
    this.stop()
    const exe = NativeLoopback.executablePath()
    if (!exe) return Promise.reject(new Error('原生采集组件不存在'))

    const args = deviceId ? ['--device', deviceId] : []
    const child = spawn(exe, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const session: Session = {
      child,
      handlers,
      stopping: false,
      stoppedReported: false,
      leftover: Buffer.alloc(0),
      stderr: '',
      startTimer: null
    }
    this.session = session

    return new Promise<NativeStreamInfo>((resolve, reject) => {
      let settled = false
      const clearStartTimer = (): void => {
        if (session.startTimer !== null) {
          clearTimeout(session.startTimer)
          session.startTimer = null
        }
      }
      const fail = (message: string): void => {
        if (settled) return
        settled = true
        clearStartTimer()
        // 启动失败时侧车可能还活着（等不到退出指令），必须自己收掉
        this.teardown(session)
        reject(new Error(message))
      }

      session.startTimer = setTimeout(() => {
        fail(`原生采集组件启动超时（${START_TIMEOUT_MS} 毫秒）`)
      }, START_TIMEOUT_MS)

      child.stdout?.on('data', (chunk: Buffer) => this.forwardPcm(session, chunk))
      child.stderr?.on('data', (chunk: Buffer) => {
        session.stderr += chunk.toString('utf8')
        let index = session.stderr.indexOf('\n')
        while (index >= 0) {
          const line = session.stderr.slice(0, index).trim()
          session.stderr = session.stderr.slice(index + 1)
          index = session.stderr.indexOf('\n')
          if (!line) continue
          let event: SidecarEvent
          try {
            event = JSON.parse(line) as SidecarEvent
          } catch {
            continue
          }
          if (event.event === 'started') {
            if (settled) continue
            settled = true
            clearStartTimer()
            resolve({
              sampleRate: Number(event.sampleRate),
              channels: Number(event.channels),
              deviceId: String(event.deviceId ?? ''),
              deviceName: String(event.deviceName ?? '')
            })
          } else if (event.event === 'error') {
            fail(String(event.message ?? '原生采集组件启动失败'))
          } else if (event.event === 'stopped' && !session.stopping && !session.stoppedReported) {
            session.stoppedReported = true
            session.handlers.onStopped(String(event.reason ?? '捕获已停止'))
          }
        }
      })
      child.on('error', err => fail(err.message))
      child.on('exit', code => {
        // 会话已被 stop() 或被更新的 start() 取代：这个 exit 属于旧进程，一律不上报
        if (this.session !== session) return
        this.session = null
        if (!settled) {
          fail(`原生采集组件异常退出（${code ?? '未知'}）`)
        } else if (!session.stopping && !session.stoppedReported) {
          session.stoppedReported = true
          session.handlers.onStopped(`原生采集组件已退出（${code ?? '未知'}）`)
        }
      })
    })
  }

  stop(): void {
    const session = this.session
    if (!session) return
    this.teardown(session)
  }

  /** 先关 stdin 让侧车自行退出，超时再强杀 */
  private teardown(session: Session): void {
    session.stopping = true
    if (this.session === session) this.session = null
    if (session.startTimer !== null) {
      clearTimeout(session.startTimer)
      session.startTimer = null
    }
    const child = session.child
    if (child.exitCode !== null || child.signalCode !== null) return
    child.stdin?.end()
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill()
    }, GRACEFUL_EXIT_MS)
    child.once('exit', () => clearTimeout(timer))
  }

  /** 管道是字节流，可能在任意位置断开；这里补齐到完整的 float32 帧再转发 */
  private forwardPcm(session: Session, chunk: Buffer): void {
    let data = chunk
    if (session.leftover.length > 0) {
      data = Buffer.concat([session.leftover, chunk])
      session.leftover = Buffer.alloc(0)
    }
    const usable = data.length - (data.length % 4)
    if (usable < data.length) session.leftover = Buffer.from(data.subarray(usable))
    if (usable === 0) return
    const frames = new Uint8Array(usable)
    frames.set(data.subarray(0, usable))
    session.handlers.onPcm(frames.buffer)
  }
}
