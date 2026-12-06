import { ipcMain, shell } from 'electron'
import { IPC } from '../../shared/ipc'
import type { SettingsPatch } from '../../shared/settings'
import type { AutoLaunch } from '../system/AutoLaunch'
import type { MainWindow } from '../window/MainWindow'
import type { SettingsRepository } from './SettingsRepository'

export function registerSettingsIpc(
  repository: SettingsRepository,
  autoLaunch: AutoLaunch,
  window: MainWindow
): void {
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
  ipcMain.handle(IPC.systemAutoLaunchSet, (_event, enabled: unknown) => {
    const want = enabled === true
    const applied = autoLaunch.set(want)
    // 让设置跟上系统：否则下次启动 sync 会把用户的取消又改回来
    repository.patch({ system: { autoLaunch: applied } })
    return { enabled: applied }
  })
  ipcMain.handle(IPC.systemOpenStartupSettings, () => {
    // ms-settings:startupapps 是 Win10/11 的「启动应用」页
    void shell.openExternal('ms-settings:startupapps')
  })

  repository.onChange(settings => {
    autoLaunch.sync(settings.system.autoLaunch)
    window.send(IPC.settingsChanged, settings)
  })
}
