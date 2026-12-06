import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { attachRendererConsole } from '../logging'

/**
 * 独立的设置面板窗口。
 *
 * 为什么不再用主窗口里的抽屉：
 * 主窗口是贴在桌面上的透明部件，锁定状态下还不接受焦点，
 * 抽屉挂在那儿既点不动也容易被误当成频谱的一部分。
 * 设置是需要专注操作的界面，拆成独立窗口后可以正常获得焦点、
 * 有自己的任务栏条目、能最小化，逻辑上也更符合"改配置"这件事。
 */
export class SettingsWindow {
  private win: BrowserWindow | null = null

  /** 当前设置窗口不透明度，创建与更新时都用它 */
  private opacity = 0.92

  /**
   * 设置窗口自身的不透明度。
   *
   * 调低后可以透过面板看到背后的频谱，边拖滑块边看效果 ——
   * 这是「实时看见调整结果」的前提：否则面板会把频谱完全盖住，
   * 参数虽然立刻生效了，但用户看不见。
   */
  setOpacity(value: number): void {
    this.opacity = Math.min(1, Math.max(0.35, value))
    if (this.win && !this.win.isDestroyed()) this.applyOpacity(this.win)
  }

  private applyOpacity(win: BrowserWindow): void {
    try {
      win.setOpacity(this.opacity)
    } catch {
      // 个别合成器不支持窗口级透明度，失败不影响功能
    }
  }

  /** 打开（或聚焦已存在的）设置窗口 */
  open(): void {
    const debug = process.env.SPECTRUM_DEBUG === '1'
    if (this.win && !this.win.isDestroyed()) {
      if (debug) console.info('[settings] 窗口已存在，聚焦')
      if (this.win.isMinimized()) this.win.restore()
      this.win.show()
      this.win.focus()
      return
    }

    if (debug) console.info('[settings] 创建新窗口')
    const created = new BrowserWindow({
      width: 940,
      height: 680,
      minWidth: 760,
      minHeight: 520,
      title: '频谱条 · 设置',
      backgroundColor: '#101219',
      // 直接显示：这个窗口不是透明部件，不怕闪一下白屏。
      // 用 show:false + ready-to-show 在这套环境里出现过 show() 后仍不可见的情况。
      show: true,
      autoHideMenuBar: true,
      // 设置窗口是普通窗口：要能被任务栏找到、能最小化
      skipTaskbar: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        // 必须 sandbox:false。实测 sandbox:true + preload 的组合在这套环境里
        // 会让窗口的 WS_VISIBLE 位一直是 0：窗口创建成功、页面也加载完，
        // 但永远看不见（Electron 的 isVisible() 也报 false）。
        sandbox: false
      }
    })
    this.win = created
    this.applyOpacity(created)
    attachRendererConsole(
      created.webContents as unknown as {
        on: (event: 'console-message', listener: (...args: unknown[]) => void) => void
      }
    )

    created.once('ready-to-show', () => {
      if (debug) console.info('[settings] 就绪')
      created.focus()
    })
    // 显式显示：只靠 show:true 在这套环境里不可靠（实测窗口建出来、页面加载完，
    // 但 WS_VISIBLE 位是 0，用户看到的是"点了没反应"）。
    // did-finish-load 是内容确定就绪的时刻，在这里再 show 一次最稳。
    created.webContents.on('did-finish-load', () => {
      if (created.isDestroyed()) return
      created.show()
      created.focus()
      if (debug) console.info(`[settings] 显示完成 visible=${created.isVisible()}`)
    })
    created.on('closed', () => {
      if (this.win === created) this.win = null
    })
    // 加载失败时把原因打出来：路径拼错会静默白屏，只有日志能定位
    created.webContents.on('did-fail-load', (_event, code, desc, url) => {
      console.warn(`[settings] 页面加载失败 code=${code} ${desc} url=${url}`)
    })

    // 同一个渲染产物，用 query 区分视图；这样不用维护两套构建
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl) {
      if (debug) console.info(`[settings] 加载 ${devUrl}?view=settings`)
      void created.loadURL(`${devUrl}?view=settings`)
    } else {
      const file = join(__dirname, '../renderer/index.html')
      if (debug) console.info(`[settings] 加载 ${file}?view=settings`)
      void created.loadFile(file, { query: { view: 'settings' } })
    }
  }

  /** 当前窗口实例，供冒烟脚本注入使用 */
  get window(): BrowserWindow | null {
    return this.win
  }

  /** 是否已经开着 */
  get isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed()
  }

  close(): void {
    if (this.win && !this.win.isDestroyed()) this.win.close()
    this.win = null
  }

  /** 应用退出时清理 */
  destroy(): void {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}

/** 应用是否已打包（与主窗口逻辑保持一致） */
export function isPackagedApp(): boolean {
  return app.isPackaged
}
