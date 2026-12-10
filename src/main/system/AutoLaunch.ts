import { execFile } from 'node:child_process'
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

/**
 * 跑一次 reg.exe。
 *
 * 必须异步：注册表读写要几十毫秒，而主线程同时在转发 PCM ——
 * 同步阻塞会让 sidecar 的 stdout 管道反压，表现为音频断流。
 */
function execReg(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('reg', args, { encoding: 'utf8', windowsHide: true, timeout: 3000 }, (err, stdout) => {
      if (err) reject(err)
      else resolve(stdout)
    })
  })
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
   * 读出整段 Run 项。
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
  private async queryRunKey(): Promise<string> {
    if (process.platform !== 'win32') return ''
    try {
      return await execReg(['query', AutoLaunch.RUN_KEY])
    } catch {
      // 项不存在时 reg 会以非零码退出，这里视为「没有自启」
      return ''
    }
  }

  /** 解析出属于本程序的条目（项名 + 值） */
  private parseEntries(out: string): Array<{ name: string; value: string }> {
    const needle = normalize(this.entryName)
    const rows: Array<{ name: string; value: string }> = []
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes('REG_SZ')) continue
      const idx = line.indexOf('REG_SZ')
      const rawName = line.slice(0, idx).trim()
      if (!normalize(rawName).includes(needle)) continue
      rows.push({ name: rawName, value: line.slice(idx + 'REG_SZ'.length).trim() })
    }
    return rows
  }

  private async registryEntries(): Promise<string[]> {
    return this.parseEntries(await this.queryRunKey()).map(row => row.name)
  }

  private async registryCommand(): Promise<string> {
    const rows = this.parseEntries(await this.queryRunKey())
    return rows[0]?.value ?? ''
  }

  /**
   * 读取**系统里**的真实状态，而不是设置里的值。
   *
   * 两者可能不一致：用户完全可以在任务管理器的「启动」页里
   * 把这一项禁用掉，此时设置里仍写着 true。
   */
  async state(): Promise<AutoLaunchState> {
    const args = ['--autostart']
    // 开发模式下进程是 Electron 可执行文件，需要带上应用目录才能正确启动
    if (!app.isPackaged) args.unshift(app.getAppPath())

    const command = await this.registryCommand()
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

  async isEnabled(): Promise<boolean> {
    return (await this.state()).enabled
  }

  async set(enabled: boolean): Promise<boolean> {
    await this.sync(enabled)
    return this.isEnabled()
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
  async sync(enabled: boolean): Promise<void> {
    if (process.platform === 'win32') {
      const existing = await this.registryEntries()
      // 先清掉所有旧项，避免同一程序留下多条互相打架
      for (const name of existing) {
        try {
          await execReg(['delete', AutoLaunch.RUN_KEY, '/v', name, '/f'])
        } catch {
          // 删不掉就跳过，后面还会重新判断
        }
      }
      if (!enabled) return

      const args = ['--autostart']
      if (!app.isPackaged) args.unshift(app.getAppPath())
      const command = [process.execPath, ...args].map(a => `"${a}"`).join(' ')
      try {
        await execReg(['add', AutoLaunch.RUN_KEY, '/v', this.entryName, '/t', 'REG_SZ', '/d', command, '/f'])
      } catch {
        // 写失败时退回 Electron 的接口，尽量把功能做成
        app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args })
      }
      return
    }
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--autostart'] })
  }
}
