import { execFileSync } from 'node:child_process'
import { app } from 'electron'

/** 开机自启的实时状态 */
export interface AutoLaunchState {
  /** 系统里当前是否真的会开机启动 */
  enabled: boolean
  /** 注册表里的命令（没有则为空串），用来确认到底登记了什么 */
  command: string
  /** 写入注册表时使用的可执行文件路径，便于排查「开了却没生效」 */
  path: string
  /** 启动参数 */
  args: string[]
  /** 是否运行在打包后的形态；开发模式下注册的是 Electron 本体 */
  packaged: boolean
}

/** 归一化：去掉大小写与分隔符差异，让 SpectrumBars / spectrum-bars / spectrum_bars 视为同一个 */
function normalize(s: string): string {
  return s.toLowerCase().replace(/[-_\s]/g, '')
}

/** 开机自启：Windows 下写在当前用户注册表的 Run 项 */
export class AutoLaunch {
  /** Run 项位置；只影响当前用户，不需要管理员权限 */
  private static readonly RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'

  /** 注册表里的项名。与打包后的 productName 一致 */
  private get entryName(): string {
    return app.getName() || 'SpectrumBars'
  }

  /**
   * 直接读注册表拿到的命令。
   *
   * 为什么要绕开 `getLoginItemSettings`：
   * 它只认「当前进程路径」对应的条目。开发模式下进程是 electron.exe，
   * 而用户实际用的是打包后的 SpectrumBars.exe —— 于是开发时永远读到 false，
   * 界面显示「未启用」，可系统明明会自启。
   *
   * 也不能按固定项名精确查：项名是 productName（SpectrumBars），
   * 而开发模式下 app.getName() 给的是包名（spectrum-bars），两者对不上。
   * 所以整段读出来再按「归一化后包含」匹配。
   */
  private registryCommand(): string {
    if (process.platform !== 'win32') return ''
    try {
      const out = execFileSync('reg', ['query', AutoLaunch.RUN_KEY], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 3000
      })
      const needle = normalize(this.entryName)
      for (const line of out.split(/\r?\n/)) {
        if (!line.includes('REG_SZ')) continue
        const idx = line.indexOf('REG_SZ')
        const rawName = line.slice(0, idx).trim()
        if (!normalize(rawName).includes(needle)) continue
        return line.slice(idx + 'REG_SZ'.length).trim()
      }
      return ''
    } catch {
      // 项不存在时 reg 会以非零码退出，这里视为「没有自启」
      return ''
    }
  }

  /**
   * 读取**系统里**的真实状态，而不是设置里的值。
   *
   * 两者可能不一致：用户完全可以在任务管理器的「启动」页里
   * 把这一项禁用掉，此时设置里仍写着 true。
   */
  state(): AutoLaunchState {
    const args = ['--autostart']
    // 开发模式下进程是 Electron 可执行文件，需要带上应用目录才能正确启动
    if (!app.isPackaged) args.unshift(app.getAppPath())

    const command = this.registryCommand()
    const loginItem = app.getLoginItemSettings().openAtLogin
    return {
      // 两个来源任一为真即视为启用：注册表是事实，API 反映系统层的开关状态
      enabled: Boolean(command) || loginItem,
      command,
      path: process.execPath,
      args,
      packaged: app.isPackaged
    }
  }

  isEnabled(): boolean {
    return this.state().enabled
  }

  set(enabled: boolean): boolean {
    this.sync(enabled)
    return this.isEnabled()
  }

  /** 列出注册表里所有属于本程序的项名 */
  private registryEntries(): string[] {
    if (process.platform !== 'win32') return []
    try {
      const out = execFileSync('reg', ['query', AutoLaunch.RUN_KEY], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 3000
      })
      const needle = normalize(this.entryName)
      const names: string[] = []
      for (const line of out.split(/\r?\n/)) {
        if (!line.includes('REG_SZ')) continue
        const idx = line.indexOf('REG_SZ')
        const rawName = line.slice(0, idx).trim()
        if (normalize(rawName).includes(needle)) names.push(rawName)
      }
      return names
    } catch {
      return []
    }
  }

  /**
   * 直接写注册表，而不是依赖 setLoginItemSettings。
   *
   * 后者只操作「当前进程路径」对应的条目：
   * 开发模式下进程是 electron.exe，用户实际装的却是 SpectrumBars.exe，
   * 于是「取消开机自启」会去删一个不存在的项，真正的条目原封不动 ——
   * 用户点了取消，重启电脑程序照样自己起来。
   *
   * 自己管注册表就没有这个问题：按项名归一化后匹配，删干净再写。
   */
  sync(enabled: boolean): void {
    if (process.platform === 'win32') {
      const existing = this.registryEntries()
      // 先清掉所有旧项，避免同一程序留下多条互相打架
      for (const name of existing) {
        try {
          execFileSync('reg', ['delete', AutoLaunch.RUN_KEY, '/v', name, '/f'], {
            windowsHide: true,
            timeout: 3000
          })
        } catch {
          // 删不掉就跳过，后面还会重新判断
        }
      }
      if (!enabled) return

      const args = ['--autostart']
      if (!app.isPackaged) args.unshift(app.getAppPath())
      const command = [process.execPath, ...args].map(a => `"${a}"`).join(' ')
      try {
        execFileSync(
          'reg',
          ['add', AutoLaunch.RUN_KEY, '/v', this.entryName, '/t', 'REG_SZ', '/d', command, '/f'],
          { windowsHide: true, timeout: 3000 }
        )
      } catch {
        // 写失败时退回 Electron 的接口，尽量把功能做成
        app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args })
      }
      return
    }
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--autostart'] })
  }
}
