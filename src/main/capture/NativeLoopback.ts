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

/**
 * 原生 WASAPI loopback 侧车进程的管理：枚举设备、启动/停止采集、把 PCM 转发给渲染进程。
 * 侧车用设备自身的混音格式采集并降混成单声道 float32，从 stdout 送出。
 */
export class NativeLoopback {
  private child: ChildProcess | null = null
  private handlers: NativeHandlers | null = null
  private stopping = false
  private stoppedReported = false
  private leftover: Buffer = Buffer.alloc(0)
  private stderr = ''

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

  /** 启动采集；侧车报告 started 时兑现，失败或提前退出时拒绝 */
  start(deviceId: string | null, handlers: NativeHandlers): Promise<NativeStreamInfo> {
    this.stop()
    const exe = NativeLoopback.executablePath()
    if (!exe) return Promise.reject(new Error('原生采集组件不存在'))

    const args = deviceId ? ['--device', deviceId] : []
    const child = spawn(exe, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    this.handlers = handlers
    this.stopping = false
    this.stoppedReported = false
    this.leftover = Buffer.alloc(0)
    this.stderr = ''

    return new Promise<NativeStreamInfo>((resolve, reject) => {
      let settled = false
      const fail = (message: string): void => {
        if (settled) return
        settled = true
        reject(new Error(message))
      }

      child.stdout?.on('data', (chunk: Buffer) => this.forwardPcm(chunk))
      child.stderr?.on('data', (chunk: Buffer) => {
        this.stderr += chunk.toString('utf8')
        let index = this.stderr.indexOf('\n')
        while (index >= 0) {
          const line = this.stderr.slice(0, index).trim()
          this.stderr = this.stderr.slice(index + 1)
          index = this.stderr.indexOf('\n')
          if (!line) continue
          let event: SidecarEvent
          try {
            event = JSON.parse(line) as SidecarEvent
          } catch {
            continue
          }
          if (event.event === 'started' && !settled) {
            settled = true
            resolve({
              sampleRate: Number(event.sampleRate),
              channels: Number(event.channels),
              deviceId: String(event.deviceId ?? ''),
              deviceName: String(event.deviceName ?? '')
            })
          } else if (event.event === 'error') {
            fail(String(event.message ?? '原生采集组件启动失败'))
          } else if (event.event === 'stopped' && !this.stopping && !this.stoppedReported) {
            this.stoppedReported = true
            this.handlers?.onStopped(String(event.reason ?? '捕获已停止'))
          }
        }
      })
      child.on('error', err => fail(err.message))
      child.on('exit', code => {
        if (this.child === child) this.child = null
        if (!settled) {
          fail(`原生采集组件异常退出（${code ?? '未知'}）`)
        } else if (!this.stopping && !this.stoppedReported) {
          this.stoppedReported = true
          this.handlers?.onStopped(`原生采集组件已退出（${code ?? '未知'}）`)
        }
      })
    })
  }

  stop(): void {
    this.stopping = true
    this.handlers = null
    this.leftover = Buffer.alloc(0)
    this.stderr = ''
    const child = this.child
    this.child = null
    if (!child) return
    // 先关 stdin 让侧车自行退出，超时再强杀
    child.stdin?.end()
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill()
    }, 800)
    child.once('exit', () => clearTimeout(timer))
  }

  /** 管道是字节流，可能在任意位置断开；这里补齐到完整的 float32 帧再转发 */
  private forwardPcm(chunk: Buffer): void {
    let data = chunk
    if (this.leftover.length > 0) {
      data = Buffer.concat([this.leftover, chunk])
      this.leftover = Buffer.alloc(0)
    }
    const usable = data.length - (data.length % 4)
    if (usable < data.length) this.leftover = Buffer.from(data.subarray(usable))
    if (usable === 0) return
    const frames = new Uint8Array(usable)
    frames.set(data.subarray(0, usable))
    this.handlers?.onPcm(frames.buffer)
  }
}
