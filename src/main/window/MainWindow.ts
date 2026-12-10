import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { BrowserWindow, screen, session } from 'electron'
import { CSP } from '../../shared/csp'
import type { BackgroundMode } from '../../shared/settings'
import { attachRendererConsole } from '../logging'
import { adaptiveBounds, pickDisplay } from './bounds'

const MIN_SIZE = { width: 560, height: 280 }

/** 窗口内的矩形，单位 DIP，原点在窗口左上角 */
export interface WindowRect {
  x: number
  y: number
  width: number
  height: number
}

export interface MainWindowOptions {
  /** 自启态：不显示窗口，只驻留托盘 */
  silent?: boolean
  /** 铺在哪块屏幕上；null 表示主屏 */
  displayId?: number | null
  alwaysOnTop?: boolean
  mousePassthrough?: boolean
  /** 启动时是否锁定（默认锁定，窗口常驻） */
  locked?: boolean
}

export class MainWindow {
  readonly win: BrowserWindow
  private alwaysOnTop: boolean
  private passthrough: boolean
  /** 锁定：窗口常驻，拒绝隐藏/最小化/关闭 */
  private locked: boolean
  /** 正在退出：让所有锁定守卫放行 */
  private quitting = false
  private readonly options: MainWindowOptions
  /** 全屏应用把窗口藏起来后，退出全屏要恢复；记录藏起来之前的可见性 */
  private hiddenByFullscreen = false
  /** 当前铺在哪块屏上；null 表示主屏 */
  private displayId: number | null

  constructor(options: MainWindowOptions = {}) {
    this.options = options
    this.alwaysOnTop = options.alwaysOnTop ?? true
    this.passthrough = options.mousePassthrough ?? true
    this.locked = options.locked ?? true
    this.displayId = options.displayId ?? null

    // 窗口始终铺满整块屏：占屏比例只缩频谱内容，由渲染层处理，
    // 这样缩小后四周不会露出桌面
    const initial = adaptiveBounds([this.resolveDisplay()], MIN_SIZE, 1)

    this.win = new BrowserWindow({
      ...initial,
      minWidth: MIN_SIZE.width,
      minHeight: MIN_SIZE.height,
      frame: false,

      transparent: true,
      backgroundColor: '#00000000',
      show: false,
      // 桌面部件不该占任务栏位置
      skipTaskbar: true,
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // 隐藏时由 FrameScheduler 自己做降速，不依赖 Chromium 的后台节流
        backgroundThrottling: false
      }
    })

    // 初始不设任何系统材质：默认档 transparent 要看到真实壁纸，
    // 材质等渲染进程同步了设置再按档位切换，避免启动瞬间先闪一下模糊。
    attachRendererConsole(
      this.win.webContents as unknown as {
        on: (event: 'console-message', listener: (...args: unknown[]) => void) => void
      }
    )

    this.win.once('ready-to-show', () => {
      // showInactive：显示但不激活。普通 show() 会把窗口顶到最前并抢走焦点，
      // 开机自启时尤其明显——用户刚进桌面，频谱条就跳到所有窗口前面。
      if (!this.options.silent) this.win.showInactive()
      this.applyFlags()
      // 钉到桌面层：加 WS_EX_TOOLWINDOW，让它不参与「显示桌面」的窗口集合
      //
      // 注意这里不再 SetWindowPos(HWND_BOTTOM)：压到 Z 序最底会被桌面壁纸盖住，
      // 「显示桌面」时表现为窗口消失（API 仍报 visible=true，实际看不见）。
      // 桌面部件只要保证"可见且不抢焦点"，层级交给系统即可。
      this.pinToDesktop()
    })

    // 必须在加载页面之前注册：晚于 loadFile 就赶不上首屏的响应头
    if (app_isPackaged()) applyCsp()

    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl) void this.win.loadURL(devUrl)
    else void this.win.loadFile(join(__dirname, '../renderer/index.html'))
    this.wireFullscreen()
    this.wireVisibility()
    this.wireCloseGuard()

    if (process.env.SPECTRUM_DEBUG === '1' || process.env.SPECTRUM_SMOKE_SHOT) forwardConsole(this.win)
  }

  get visible(): boolean {
    if (!this.alive()) return false
    return this.win.isVisible() && !this.win.isMinimized()
  }

  get flags(): { alwaysOnTop: boolean; mousePassthrough: boolean; visible: boolean } {
    return { alwaysOnTop: this.alwaysOnTop, mousePassthrough: this.passthrough, visible: this.visible }
  }

  /**
   * 所有窗口操作前都要过这一关。
   *
   * 退出流程里 Electron 会先销毁 BrowserWindow 再触发 close/hide 事件，
   * 我们的锁定守卫此时若还调用 show()/focus()，就会抛
   * "Object has been destroyed"。这是重启后弹错误框的直接原因。
   */
  private alive(): boolean {
    return !this.win.isDestroyed()
  }

  show(): void {
    if (!this.alive()) return
    if (this.win.isMinimized()) this.win.restore()
    // 一律 showInactive：这个窗口永不抢焦点，显示也只管"露出来"
    if (!this.win.isVisible()) this.win.showInactive()
    this.enforceTaskbarHidden()
    this.applyFlags()
    this.emitFlags()
  }

  /**
   * 把窗口钉到桌面层，让它不参与「显示桌面」。
   *
   * 关键是把窗口的 owner（GWLP_HWNDPARENT）设成 **SHELLDLL_DefView** ——
   * 桌面图标容器窗口。窗口成了它的一部分，Win+D 切换桌面时不会把它算进要隐藏的集合。
   *
   * 注意不能锚到 Progman：Win10 1903 起（含所有 Win11）桌面层级变了，
   * SHELLDLL_DefView 不再挂在 Progman 下，而是挂在某个 WorkerW 下。
   * 所以两处都要找一遍，找到哪个用哪个。
   *
   * 也不能 SetParent：跨进程 SetParent 在这套环境里静默失败（parent 仍为 0），
   * 只有 SetWindowLongPtr(GWLP_HWNDPARENT) 有效。
   */
  private pinToDesktop(): void {
    if (process.platform !== 'win32' || !this.alive()) return
    try {
      const handle = this.win.getNativeWindowHandle()
      const hwnd =
        handle.length >= 8 ? handle.readBigUInt64LE(0).toString() : handle.readUInt32LE(0).toString()
      const script = [
        `Add-Type -Name N -Namespace P -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);`,
        `[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);`,
        `[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);`,
        `[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern IntPtr FindWindow(string c, string n);`,
        `[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string n);'`,
        `$h = [IntPtr]${hwnd}`,
        // 1) 先在 Progman 下找 SHELLDLL_DefView（Win10 1903 之前的结构）
        `$def = [IntPtr]::Zero`,
        `$pm = [P.N]::FindWindow("Progman", [NullString]::Value)`,
        `if ($pm -ne [IntPtr]::Zero) { $def = [P.N]::FindWindowEx($pm, [IntPtr]::Zero, "SHELLDLL_DefView", [NullString]::Value) }`,
        // 2) 找不到就遍历所有 WorkerW（Win10 1903+ / Win11 的结构）
        `if ($def -eq [IntPtr]::Zero) {`,
        `  $w = [IntPtr]::Zero`,
        `  while ($true) {`,
        `    $w = [P.N]::FindWindowEx([IntPtr]::Zero, $w, "WorkerW", [NullString]::Value)`,
        `    if ($w -eq [IntPtr]::Zero) { break }`,
        `    $def = [P.N]::FindWindowEx($w, [IntPtr]::Zero, "SHELLDLL_DefView", [NullString]::Value)`,
        `    if ($def -ne [IntPtr]::Zero) { break }`,
        `  }`,
        `}`,
        // 3) 设 owner + WS_EX_TOOLWINDOW(0x80)
        `if ($def -ne [IntPtr]::Zero) { [P.N]::SetWindowLongPtr($h, -8, $def) | Out-Null }`,
        `$ex = [P.N]::GetWindowLong($h, -20)`,
        `[P.N]::SetWindowLong($h, -20, ($ex -bor 0x80)) | Out-Null`,
        `Write-Output ("defView=" + $def + " progman=" + $pm + " ex=" + [P.N]::GetWindowLong($h, -20))`
      ].join('\n')
      execFile(
        'powershell',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', script],
        (err: Error | null, stdout: string) => {
          if (process.env.SPECTRUM_DEBUG === '1') {
            if (err) console.warn('[window] 钉桌面失败', err.message)
            else console.info(`[window] 钉桌面 ${String(stdout).trim()}`)
          }
        }
      )
    } catch (err) {
      if (process.env.SPECTRUM_DEBUG === '1') console.warn('[window] 钉桌面异常', err)
    }
  }

  /** 桌面部件不该出现在任务栏，任何显示动作之后都重申一次 */
  private enforceTaskbarHidden(): void {
    if (!this.alive()) return
    try {
      this.win.setSkipTaskbar(true)
    } catch {
      // 部分平台/窗口状态下会抛错，忽略即可
    }
  }

  hide(): void {
    // 锁定状态下窗口常驻，任何"隐藏"请求都被忽略，
    // 否则用户误触托盘或快捷键就没有找回入口了。
    if (this.locked || !this.alive()) return
    this.win.hide()
    this.emitFlags()
  }

  toggleVisible(): void {
    if (this.visible) this.hide()
    else this.show()
  }

  focus(): void {
    // 窗口不接受焦点，focus() 退化成"确保可见"
    this.show()
  }

  minimize(): void {
    if (this.locked || !this.alive()) return
    this.win.minimize()
    this.emitFlags()
  }

  close(): void {
    // 锁定状态下关闭按钮无效；解锁后才允许真正关闭
    if (this.locked) return
    this.win.close()
  }

  /**
   * 锁定状态。开启时窗口不可隐藏、不可最小化、不可关闭，
   * 同时拦截 Alt+F4 这类系统级关闭，保证频谱始终常驻桌面。
   *
   * 还会关掉「可聚焦」：Windows 上点击窗口会把它激活并提到最前，
   * 那是系统级行为，只有 focusable=false 才拦得住。
   */
  setLocked(locked: boolean): void {
    this.locked = locked
    if (!this.alive()) return
    // 窗口始终不接受焦点，锁定与否都不改变这一点；
    // 锁定真正的差别在于拒绝隐藏/关闭/拖动。
    if (locked && !this.win.isVisible()) this.win.showInactive()
    this.applyFlags()
    this.emitFlags()
  }

  get isLocked(): boolean {
    return this.locked
  }

  /**
   * 置顶：必须用 'screen-saver' 层级，'normal' 会被其他置顶窗口盖住。
   * 穿透与置顶互相独立，可以同时开启。
   */
  /** 换一块屏幕铺：立刻搬过去 */
  setDisplay(displayId: number | null): void {
    this.displayId = displayId
    if (!this.alive()) return
    this.win.setBounds(adaptiveBounds([this.resolveDisplay()], MIN_SIZE, 1))
  }

  /** 选中的屏已经拔掉时回退主屏 */
  private resolveDisplay(): Electron.Display {
    return pickDisplay(screen.getAllDisplays(), this.displayId, screen.getPrimaryDisplay())
  }

  setAlwaysOnTop(on: boolean): void {
    this.alwaysOnTop = on
    this.applyFlags()
    this.emitFlags()
  }

  /** 开关穿透的"策略"；实际是否穿透还要看当前是否处于 hover 交互态 */
  setMousePassthrough(on: boolean): void {
    this.passthrough = on
    this.applyFlags()
    this.emitFlags()
  }

  /** 渲染进程上报指针进入/离开可交互区域 */
  setInteractive(_interactive: boolean): void {
    // 窗口恒定穿透，这里保留签名只为兼容旧的 IPC 调用
  }

  /**
   * 可交互矩形。现在频谱窗口整体不接收鼠标，这里保留接口只为兼容旧调用，
   * 不再据此切换穿透状态。
   */
  setInteractiveRects(_rects: WindowRect[]): void {
    // 不再需要可交互区域：频谱窗口完全不吃鼠标
  }

  /**
   * 应用窗口状态。
   *
   * 频谱窗口是纯展示的桌面部件：不接收任何鼠标、不抢焦点、不置顶。
   * 之前那套"光标进入控制区就临时可交互"的逻辑全部取消 ——
   * 只要窗口能被点到，点击就会把它激活并顶到最前，这对桌面部件是干扰。
   * 所有操作（设置、退出、锁定）统一走托盘菜单。
   */
  private applyFlags(): void {
    if (this.win.isDestroyed()) return
    // 永不置顶：置顶会把别人的窗口压在下面，也和"桌面部件"的定位相悖
    this.win.setAlwaysOnTop(false)
    // 永远穿透：点击直接落到桌面或其他应用上
    this.win.setIgnoreMouseEvents(true, { forward: true })
    this.win.setFocusable(false)
  }

  /**
   * 背景已固定为完全透明，不再使用任何系统级材质。
   *
   * 实测结论：对透明窗口调用 setBackgroundMaterial（哪怕是 'none'）
   * 也会让 DWM 进入材质合成路径，窗口被铺上 #121212 底板，透明彻底失效。
   * 所以这里只保留方法签名供 IPC 调用，内部什么都不做。
   */
  setBackgroundMode(_mode: BackgroundMode): void {
    // 刻意留空：不触碰 DWM 才能保证壁纸原样透出
  }

  send(channel: string, payload?: unknown): void {
    if (this.win.isDestroyed()) return
    this.win.webContents.send(channel, payload)
  }

  dispose(): void {}

  /** 全屏应用（游戏/视频）时不挡住画面：隐藏窗口，退出全屏再恢复 */
  private wireFullscreen(): void {
    this.win.on('enter-full-screen', () => {
      if (!this.visible) return
      this.hiddenByFullscreen = true
      this.win.hide()
    })
    this.win.on('leave-full-screen', () => {
      if (!this.hiddenByFullscreen) return
      this.hiddenByFullscreen = false
      this.win.show()
    })
  }

  /**
   * 锁定状态下拦截所有关闭来源：标题栏 X、Alt+F4、任务栏关闭。
   * 这是最后一道闸 —— 光把按钮变灰不够，系统级快捷键仍会触发 close。
   *
   * 但退出流程必须放行：app.quit() 也会走 close 事件，
   * 如果在这里无条件拦截，程序就永远关不掉了。
   */
  private wireCloseGuard(): void {
    const logEvent = (name: string): void => {
      if (process.env.SPECTRUM_DEBUG !== '1') return
      console.info(
        `[window] 事件 ${name} visible=${this.alive() ? this.win.isVisible() : '-'} minimized=${
          this.alive() ? this.win.isMinimized() : '-'
        }`
      )
    }
    this.win.on('minimize', () => logEvent('minimize'))
    this.win.on('restore', () => logEvent('restore'))
    this.win.on('hide', () => logEvent('hide'))
    this.win.on('show', () => logEvent('show'))

    // 诊断「显示桌面」到底往窗口发了什么消息（仅 debug）
    if (process.env.SPECTRUM_DEBUG === '1') {
      const watched: Array<[number, string]> = [
        [0x0018, 'WM_SHOWWINDOW'],
        [0x0112, 'WM_SYSCOMMAND']
      ]
      for (const [msg, name] of watched) {
        try {
          this.win.hookWindowMessage(msg, (_wParam: Buffer) => {
            const wp = _wParam.length >= 4 ? _wParam.readUInt32LE(0) : 0
            console.info(`[window] 消息 ${name} wParam=0x${wp.toString(16)}`)
          })
        } catch {
          // 个别消息在某些平台上不可 hook，忽略
        }
      }
    }

    this.win.on('close', event => {
      if (!this.locked) return
      // 正在退出：放行，让 Electron 正常销毁窗口
      if (this.quitting) return
      if (!this.alive()) return
      event.preventDefault()
      this.show()
    })

    // 锁定时连位置和尺寸也固定：拖动、边缘拉伸、系统菜单的"移动"全部拦下。
    // 只禁用可拖拽区域不够 —— Alt+Space 的移动、以及缩放边框都绕得过 CSS。
    this.win.on('will-move', event => {
      if (this.locked && this.alive()) event.preventDefault()
    })
    this.win.on('will-resize', event => {
      if (this.locked && this.alive()) event.preventDefault()
    })

    // 「显示桌面」（任务栏右下角 / Win+D）会把所有窗口最小化。
    // 这个动作没有可取消的事件，只能在最小化发生后立刻还原。
    //
    // 注意不再判断 locked：频谱窗口是纯展示部件，任何时候都不该被
    // "显示桌面"清掉。之前的实现只在锁定时拦，没开锁就会被隐藏。
    this.win.on('minimize', () => {
      if (this.quitting || !this.alive()) return
      this.win.restore()
      this.win.showInactive()
    })

    // 有些「显示桌面」实现走的是 hide 而非 minimize，这里再兜一道。
    // 但全屏应用触发的隐藏是合法的，要放行，否则会盖在游戏/视频上。
    this.win.on('hide', () => {
      if (this.quitting || !this.alive()) return
      if (this.hiddenByFullscreen) return
      this.win.showInactive()
    })
  }

  /**
   * 标记进入退出流程。
   * 调用后所有锁定守卫立刻放行，避免"关不掉"或"窗口已销毁还在 show"。
   */
  beginQuit(): void {
    this.quitting = true
  }

  private wireVisibility(): void {
    this.win.on('show', () => this.emitFlags())
    this.win.on('hide', () => this.emitFlags())
    this.win.on('minimize', () => this.emitFlags())
    this.win.on('restore', () => this.emitFlags())
  }

  private emitFlags(): void {
    this.send('window:flags-changed', this.flags)
  }
}

function app_isPackaged(): boolean {
  // 只在打包后加 CSP：开发模式需要 Vite 的内联脚本与 HMR 连接
  return process.env.ELECTRON_RENDERER_URL === undefined
}

function applyCsp(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CSP]
      }
    })
  })
}

/** 把渲染进程的 console 输出转到终端（调试与冒烟验证用） */
function forwardConsole(win: BrowserWindow): void {
  win.webContents.on('console-message', (...args: unknown[]) => {
    const first = args[0]
    const message =
      typeof first === 'object' && first !== null && 'message' in first
        ? String((first as { message: unknown }).message)
        : String(args[1] ?? '')
    if (message) console.info(message)
  })
}
