import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Menu, nativeImage, Tray } from 'electron'

export interface TrayHandlers {
  visible(): boolean
  alwaysOnTop(): boolean
  mousePassthrough(): boolean
  /** 窗口是否处于锁定状态 */
  locked(): boolean
  /** 渲染进程是否正在录屏 */
  recording(): boolean
  toggleVisible(): void
  setAlwaysOnTop(on: boolean): void
  setMousePassthrough(on: boolean): void
  setLocked(on: boolean): void
  /** 截一张当前画面（频谱 + 歌词） */
  saveShot(): void
  /** 开始或停止录屏 */
  toggleRecording(): void
  openExportFolder(): void
  openSettings(): void
  quit(): void
}

/**
 * 托盘图标路径。打包后图标在 resources/ 下（extraResources），
 * 开发态在 build/ 下；相对路径在便携版会失效，所以必须用 __dirname / resourcesPath 拼绝对路径。
 */
export function trayIconPath(packaged: boolean): string | null {
  const candidates = packaged
    ? [
        join(process.resourcesPath, 'icon-tray-32.png'),
        join(process.resourcesPath, 'icon-tray-16.png'),
        join(process.resourcesPath, 'icon.png')
      ]
    : [
        join(__dirname, '../../build/icon-tray-32.png'),
        join(__dirname, '../../build/icon-tray-16.png'),
        join(__dirname, '../../build/icon.png')
      ]
  return candidates.find(candidate => existsSync(candidate)) ?? null
}

export class AppTray {
  private tray: Tray | null = null
  private readonly handlers: TrayHandlers

  constructor(handlers: TrayHandlers) {
    this.handlers = handlers
  }

  /** 创建失败返回 false，由调用方回退到"显示窗口"模式，避免既没窗口也没托盘 */
  create(packaged: boolean): boolean {
    const iconPath = trayIconPath(packaged)
    if (process.env.SPECTRUM_DEBUG === '1') {
      console.info(
        `[tray] packaged=${packaged} resourcesPath=${process.resourcesPath} icon=${iconPath ?? '未找到'}`
      )
    }
    if (!iconPath) {
      console.warn('[tray] 找不到托盘图标，跳过托盘创建')
      return false
    }
    try {
      const icon = nativeImage.createFromPath(iconPath)
      if (icon.isEmpty()) {
        console.warn('[tray] 托盘图标为空，跳过托盘创建', iconPath)
        return false
      }
      const tray = new Tray(icon)
      tray.setToolTip('频谱条')
      // 单击切换显示/隐藏
      tray.on('click', () => this.handlers.toggleVisible())
      // 右键改成现建现弹，才能保证勾选态是读的实时值而不是创建时快照
      tray.on('right-click', () => this.popup())
      this.tray = tray
      if (process.env.SPECTRUM_DEBUG === '1') console.info('[tray] 托盘创建成功')
      return true
    } catch (err) {
      console.warn('[tray] 创建托盘失败，回退到窗口模式', err)
      this.tray = null
      return false
    }
  }

  /**
   * 现建现弹。勾选态必须读实时状态而不是缓存：
   * 窗口可能被标题栏的关闭按钮、全屏事件或渲染进程改过。
   */
  popup(): void {
    const tray = this.tray
    if (!tray || tray.isDestroyed()) return
    const locked = this.handlers.locked()
    const menu = Menu.buildFromTemplate([
      {
        label: locked ? '显示频谱（已锁定）' : '显示频谱',
        type: 'checkbox',
        checked: this.handlers.visible(),
        // 锁定状态下不允许隐藏，直接禁用这一项
        enabled: !locked,
        click: () => this.handlers.toggleVisible()
      },
      {
        label: '锁定窗口',
        type: 'checkbox',
        checked: locked,
        click: item => this.handlers.setLocked(item.checked)
      },
      { type: 'separator' },
      {
        label: '保存截图',
        click: () => this.handlers.saveShot()
      },
      {
        // 录制状态由渲染进程上报：现建现弹读的是实时值
        label: this.handlers.recording() ? '停止录制' : '开始录制（最长 60 秒）',
        click: () => this.handlers.toggleRecording()
      },
      {
        label: '打开导出目录',
        click: () => this.handlers.openExportFolder()
      },
      { type: 'separator' },
      {
        label: '设置…',
        click: () => this.handlers.openSettings()
      },
      { type: 'separator' },
      {
        label: locked ? '退出（需先解锁）' : '退出',
        enabled: !locked,
        click: () => this.handlers.quit()
      }
    ])
    tray.popUpContextMenu(menu)
  }

  destroy(): void {
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy()
    this.tray = null
  }
}
