import { powerMonitor } from 'electron'
import { IPC } from '../../shared/ipc'
import type { MainWindow } from '../window/MainWindow'

/** 系统睡眠恢复后音频流通常已经失效，通知渲染进程重建 */
export function registerPowerEvents(window: MainWindow): void {
  powerMonitor.on('resume', () => window.send(IPC.systemPowerResume))
}
