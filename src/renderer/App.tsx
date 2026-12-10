import { useEffect, useRef, useState } from 'react'
import type { LyricsPayload } from '../shared/ipc'
import type { EngineStatus } from '../shared/status'
import type { CaptureProvider } from './capture/CaptureProvider'
import { FallbackCaptureProvider } from './capture/FallbackCaptureProvider'
import { LoopbackDisplayMediaProvider } from './capture/LoopbackDisplayMediaProvider'
import { MockCaptureProvider } from './capture/MockCaptureProvider'
import { NativeWasapiProvider } from './capture/NativeWasapiProvider'
import { Engine } from './engine/Engine'
import { CanvasExporter } from './export/CanvasExporter'
import { SettingsStore, useSettings } from './state/settingsStore'
import { backgroundStyle } from './ui/background'
import { LyricsCanvas } from './ui/LyricsCanvas'
import { StatusToast } from './ui/StatusToast'

const INITIAL_STATUS: EngineStatus = {
  state: 'idle',
  message: null,
  notice: null,
  sources: [],
  selectable: false,
  providerId: 'loopback',
  barCount: 0,
  fps: 0,
  frameTimeP95: 0,
  quality: 0,
  degraded: false,
  pcmBacklog: 0
}

interface BootInfo {
  mock: boolean
  debug: boolean
  nativeCapture: boolean
}

export function App() {
  const [store, setStore] = useState<SettingsStore | null>(null)
  const [info, setInfo] = useState<BootInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([window.spectrum.settings.get(), window.spectrum.app.info()])
      .then(([settings, appInfo]) => {
        if (cancelled) return
        setInfo(appInfo)
        setStore(new SettingsStore(settings))
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => () => store?.dispose(), [store])

  if (error) return <div className="fatal">启动失败：{error}</div>
  if (!store || !info) return <div className="boot" />
  return <SpectrumApp store={store} mock={info.mock} debug={info.debug} nativeCapture={info.nativeCapture} />
}

function SpectrumApp({
  store,
  mock,
  debug,
  nativeCapture
}: {
  store: SettingsStore
  mock: boolean
  debug: boolean
  nativeCapture: boolean
}) {
  const settings = useSettings(store)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<Engine | null>(null)
  const [status, setStatus] = useState<EngineStatus>(INITIAL_STATUS)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const provider: CaptureProvider = mock
      ? new MockCaptureProvider()
      : nativeCapture
        ? new FallbackCaptureProvider(new NativeWasapiProvider(), new LoopbackDisplayMediaProvider())
        : new LoopbackDisplayMediaProvider()
    const engine = new Engine({ canvas, store, provider, onStatus: setStatus, debug })
    engineRef.current = engine
    void engine.start()
    return () => {
      engine.dispose()
      engineRef.current = null
    }
  }, [store, mock, debug, nativeCapture])

  // 背景永久透明：不画底色、不做毛玻璃。
  // backdrop-filter 即使 blur 为 0 也会让 Chromium 建立不透明合成层，
  // 在透明窗口上表现为"壁纸被一层白板挡住"，所以整条链路都要清掉。
  useEffect(() => {
    const style = backgroundStyle()
    const root = document.documentElement
    root.style.setProperty('--glass-bg', style.bg)
    root.style.setProperty('--glass-blur', style.blur)
    root.style.setProperty('--glass-saturate', style.saturate)
    root.dataset.bg = 'transparent'
    void window.spectrum.window.setBackgroundMode('transparent')
  }, [])

  // 需要用户手势时，点击窗口任意处恢复
  useEffect(() => {
    if (status.state !== 'needs-gesture') return
    const handler = (): void => engineRef.current?.requestStart()
    window.addEventListener('pointerdown', handler, { once: true })
    return () => window.removeEventListener('pointerdown', handler)
  }, [status.state])

  // 歌词：主进程每 250ms 推一次媒体状态；lines 只在换文件时携带，缺省沿用上一份
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null)
  useEffect(
    () =>
      window.spectrum.lyrics.onState(payload => {
        setLyrics(prev => (payload.lines === undefined && prev ? { ...payload, lines: prev.lines } : payload))
      }),
    []
  )

  // 把引擎状态同步给主进程，独立设置窗口通过 IPC 查询它来显示柱数/采集状态
  useEffect(() => {
    window.spectrum.status.report(status)
  }, [status])

  // 托盘菜单里的「保存截图 / 开始录制」：频谱与歌词两块画布合成后导出
  useEffect(() => {
    const layers = (): HTMLCanvasElement[] => {
      const out: HTMLCanvasElement[] = []
      const spectrum = canvasRef.current
      if (spectrum) out.push(spectrum)
      const lyrics = document.querySelector<HTMLCanvasElement>('canvas.lyrics-canvas')
      if (lyrics) out.push(lyrics)
      return out
    }
    const exporter = new CanvasExporter(
      layers,
      (data, ext) => window.spectrum.exporter.save(data, ext),
      recording => window.spectrum.exporter.reportRecording(recording)
    )
    const offShot = window.spectrum.exporter.onShot(() => {
      void exporter.snapshot().then(path => {
        if (path) console.info(`[export] 截图已保存：${path}`)
      })
    })
    const offRecord = window.spectrum.exporter.onRecordToggle(() => {
      if (exporter.isRecording) {
        void exporter.stopRecording().then(path => {
          if (path) console.info(`[export] 录屏已保存：${path}`)
        })
      } else if (!exporter.startRecording()) {
        console.warn('[export] 当前环境不支持录制')
      }
    })
    return () => {
      offShot()
      offRecord()
      exporter.dispose()
    }
  }, [])

  // 频谱窗口是纯展示的桌面部件：没有任何可点区域，也就不需要上报交互矩形。
  // 所有操作（设置、退出、锁定）都在托盘菜单里。
  return (
    <div className={`app${settings.system.locked ? ' is-locked' : ''}`}>
      <div className="glass" />
      <main className="stage">
        <canvas ref={canvasRef} className="spectrum" />
        {status.state === 'needs-gesture' && <div className="start-hint">点击任意处开始捕获系统音频</div>}
        {lyrics && <LyricsCanvas payload={lyrics} settings={settings.lyrics} />}
      </main>
      {/* 模拟信号会按节拍合成鼓点，和真实音乐的观感极像。
          必须标出来，否则用户会以为是系统音频在响而怀疑采集出错。 */}
      {status.providerId === 'mock' && (
        <div className="mock-badge" title="当前是模拟信号，不是系统音频">
          模拟信号
        </div>
      )}
      <StatusToast status={status} onRetry={() => engineRef.current?.requestStart()} />
    </div>
  )
}
