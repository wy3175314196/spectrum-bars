import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioGraph } from '../../src/renderer/capture/AudioGraph'
import type { CaptureProvider } from '../../src/renderer/capture/CaptureProvider'
import { CaptureSupervisor } from '../../src/renderer/capture/CaptureSupervisor'
import type { AudioSourceInfo } from '../../src/shared/status'

class FakeGraph {
  running = true
  attachCount = 0
  detachCount = 0
  contextState = 'running'
  private listener: ((running: boolean) => void) | null = null

  get context(): AudioContext {
    return { state: this.contextState, resume: async () => undefined } as unknown as AudioContext
  }

  onStateChange(listener: (running: boolean) => void): void {
    this.listener = listener
  }

  attach(): void {
    this.attachCount++
  }

  detach(): void {
    this.detachCount++
  }

  setRunning(running: boolean): void {
    this.running = running
    this.listener?.(running)
  }
}

class FakeProvider implements CaptureProvider {
  readonly id = 'loopback' as const
  readonly selectable = false
  openCalls = 0
  closeCalls = 0
  sources: AudioSourceInfo[] = [{ id: 'default', label: '默认输出', isDefault: true }]
  openImpl: () => Promise<AudioNode> = async () => ({}) as AudioNode
  private ended: (() => void) | null = null

  onEnded(listener: () => void): void {
    this.ended = listener
  }

  async listSources(): Promise<AudioSourceInfo[]> {
    return this.sources
  }

  async open(): Promise<AudioNode> {
    this.openCalls++
    return this.openImpl()
  }

  async close(): Promise<void> {
    this.closeCalls++
  }

  fireEnded(): void {
    this.ended?.()
  }
}

function domError(name: string): Error {
  const error = new Error(name)
  error.name = name
  return error
}

function setup() {
  const graph = new FakeGraph()
  const provider = new FakeProvider()
  const emit = vi.fn()
  const supervisor = new CaptureSupervisor(graph as unknown as AudioGraph, provider, emit)
  return { graph, provider, emit, supervisor }
}

describe('CaptureSupervisor', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('正常启动后进入 running 并接入节点', async () => {
    const { graph, provider, supervisor } = setup()
    await supervisor.start()
    expect(supervisor.status().state).toBe('running')
    expect(provider.openCalls).toBe(1)
    expect(graph.attachCount).toBe(1)
  })

  it('需要用户手势时停在 needs-gesture，不自动重试', async () => {
    const { provider, supervisor } = setup()
    provider.openImpl = async () => {
      throw domError('InvalidStateError')
    }
    await supervisor.start()
    expect(supervisor.status().state).toBe('needs-gesture')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(provider.openCalls).toBe(1)
  })

  it('权限被拒时进入 error，不自动重试', async () => {
    const { provider, supervisor } = setup()
    provider.openImpl = async () => {
      throw domError('NotAllowedError')
    }
    await supervisor.start()
    expect(supervisor.status().state).toBe('error')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(provider.openCalls).toBe(1)
  })

  it('未知失败按退避重试，超过次数后进入 error', async () => {
    const { provider, supervisor } = setup()
    provider.openImpl = async () => {
      throw new Error('设备忙')
    }
    await supervisor.start()
    expect(supervisor.status().state).toBe('recovering')
    await vi.advanceTimersByTimeAsync(500)
    expect(provider.openCalls).toBe(2)
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000 + 1000)
    expect(provider.openCalls).toBe(6)
    expect(supervisor.status().state).toBe('error')
  })

  it('重试成功后恢复 running 并清零重试计数', async () => {
    const { provider, supervisor } = setup()
    let fail = true
    provider.openImpl = async () => {
      if (fail) throw new Error('暂时失败')
      return {} as AudioNode
    }
    await supervisor.start()
    fail = false
    await vi.advanceTimersByTimeAsync(500)
    expect(supervisor.status().state).toBe('running')
  })

  it('音频流意外结束时重建', async () => {
    const { provider, supervisor } = setup()
    await supervisor.start()
    provider.fireEnded()
    await vi.advanceTimersByTimeAsync(0)
    expect(provider.openCalls).toBe(2)
    expect(provider.closeCalls).toBeGreaterThanOrEqual(1)
    expect(supervisor.status().state).toBe('running')
  })

  it('输出设备集合变化时重建并给出提示，集合不变时不重建', async () => {
    const { provider, supervisor } = setup()
    await supervisor.refreshSources()
    await supervisor.start()
    await supervisor.handleDeviceChange()
    expect(provider.openCalls).toBe(1)

    provider.sources = [
      { id: 'default', label: '默认输出', isDefault: true },
      { id: 'usb', label: 'USB 耳机', isDefault: false }
    ]
    await supervisor.handleDeviceChange()
    expect(provider.openCalls).toBe(2)
    expect(supervisor.status().notice).toContain('音频输出设备已变化')
  })

  it('内置 loopback 不允许指定设备', async () => {
    const { provider, supervisor } = setup()
    await supervisor.start()
    supervisor.selectSource('usb')
    await vi.advanceTimersByTimeAsync(0)
    expect(provider.openCalls).toBe(1)
  })

  it('上下文被挂起时尝试恢复，恢复不了则提示点击', async () => {
    const { graph, supervisor } = setup()
    await supervisor.start()
    graph.contextState = 'suspended'
    graph.setRunning(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(supervisor.status().state).toBe('needs-gesture')
  })

  it('并发的 start 串行执行，第二次会先关掉第一次的会话', async () => {
    const { provider, supervisor } = setup()
    const gate: { release: (() => void) | null } = { release: null }
    provider.openImpl = async () => {
      // 只有第一次 open 卡住，用来观察第二个 start 是否会插队
      if (gate.release === null) {
        await new Promise<void>(resolve => {
          gate.release = resolve
        })
      }
      return {} as AudioNode
    }

    const first = supervisor.start()
    const second = supervisor.start()
    await vi.advanceTimersByTimeAsync(0)
    // 第一个还卡在 open：排队之后第二个不能插进来
    expect(provider.openCalls).toBe(1)

    gate.release?.()
    await Promise.all([first, second])
    expect(provider.openCalls).toBe(2)
    expect(provider.closeCalls).toBe(1)
    expect(supervisor.status().state).toBe('running')
  })

  it('dispose 之后不再启动', async () => {
    const { provider, supervisor } = setup()
    supervisor.dispose()
    await supervisor.start()
    expect(provider.openCalls).toBe(0)
  })
})
