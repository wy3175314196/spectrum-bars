const DEBOUNCE_MS = 300

/** 监听音频设备变化，去抖后回调（拔插设备时系统会连续触发多次） */
export class DeviceWatcher {
  private timer: ReturnType<typeof setTimeout> | null = null
  private listening = false

  constructor(private readonly onChange: () => void) {}

  start(): void {
    if (this.listening || !navigator.mediaDevices?.addEventListener) return
    navigator.mediaDevices.addEventListener('devicechange', this.handleChange)
    this.listening = true
  }

  stop(): void {
    if (this.listening) {
      navigator.mediaDevices.removeEventListener('devicechange', this.handleChange)
      this.listening = false
    }
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private readonly handleChange = (): void => {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.onChange()
    }, DEBOUNCE_MS)
  }
}
