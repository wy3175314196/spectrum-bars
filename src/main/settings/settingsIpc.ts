import { BrowserWindow, ipcMain, shell } from 'electron'
import { IPC } from '../../shared/ipc'
import type { SettingsPatch } from '../../shared/settings'
import type { AutoLaunch } from '../system/AutoLaunch'
import type { SettingsRepository } from './SettingsRepository'

export function registerSettingsIpc(repository: SettingsRepository, autoLaunch: AutoLaunch): void {
  ipcMain.handle(IPC.settingsGet, () => repository.get())
  ipcMain.handle(IPC.settingsPatch, (_event, patch: SettingsPatch) => repository.patch(patch))

  /*
   * 开机自启单独走一对 IPC，而不是靠 settingsPatch。
   *
   * 因为「设置里的值」和「系统里的真实状态」会不一致：
   * 用户可以在任务管理器的启动页里禁用它，此时设置仍写着 true。
   * 界面必须读到真实状态，写回时也要以系统返回的结果为准。
   */
  ipcMain.handle(IPC.systemAutoLaunchGet, () => autoLaunch.state())
  ipcMain.handle(IPC.systemAutoLaunchSet, async (_event, enabled: unknown) => {
    const want = enabled === true
    const applied = await autoLaunch.set(want)
    // 让设置跟上系统：否则下次启动 sync 会把用户的取消又改回来
    repository.patch({ system: { autoLaunch: applied } })
    return { enabled: applied }
  })
  ipcMain.handle(IPC.systemOpenStartupSettings, () => {
    // ms-settings:startupapps 是 Win10/11 的「启动应用」页
    void shell.openExternal('ms-settings:startupapps')
  })

  /*
   * 设置变更要广播给**所有**窗口。
   *
   * 只发给主窗口的话，设置面板永远看不到别处改的东西（托盘切换开关、
   * 主窗口里的操作），面板上的显示会一直是旧值 —— 用户在面板里点一下，
   * 存下的就是那份旧值。面板自己的补丁有乐观更新兜底，
   * 但外部变更只能靠这条广播。
   */
  /*
   * 只在「设置里的值」真的变了时才动注册表。
   *
   * 每次设置变更都同步一遍的话，拖任何滑块都会重写注册表：
   * 既把主线程拖进几次进程创建（PCM 转发会被卡住），
   * 也会把用户在任务管理器里手动禁用的自启悄悄恢复。
   */
  let lastAutoLaunch = repository.get().system.autoLaunch
  repository.onChange(settings => {
    if (settings.system.autoLaunch !== lastAutoLaunch) {
      lastAutoLaunch = settings.system.autoLaunch
      void autoLaunch.sync(settings.system.autoLaunch)
    }
    for (const target of BrowserWindow.getAllWindows()) {
      if (target.isDestroyed()) continue
      target.webContents.send(IPC.settingsChanged, settings)
    }
  })
}
