import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import { NativeLoopback } from '../capture/NativeLoopback'
import type { MainWindow } from '../window/MainWindow'

export function registerSystemIpc(window: MainWindow, native: NativeLoopback): void {
  ipcMain.on(IPC.windowMinimize, () => window.minimize())
  ipcMain.on(IPC.windowClose, () => window.close())
  ipcMain.handle(IPC.windowSetBackgroundMode, (_event, mode: unknown) => {
    // 渲染进程传来的值不可信，只接受三种合法档位
    if (mode === 'transparent' || mode === 'glass' || mode === 'solid') window.setBackgroundMode(mode)
  })
  ipcMain.handle(IPC.windowSetInteractive, (_event, rects: unknown) => {
    // 渲染进程传来的值不可信：逐项校验成数字矩形，非法项直接丢弃
    if (!Array.isArray(rects)) return
    const clean = []
    for (const item of rects) {
      if (typeof item !== 'object' || item === null) continue
      const r = item as Record<string, unknown>
      const nums = [r.x, r.y, r.width, r.height]
      if (!nums.every(v => typeof v === 'number' && Number.isFinite(v))) continue
      clean.push({ x: r.x as number, y: r.y as number, width: r.width as number, height: r.height as number })
    }
    window.setInteractiveRects(clean)
  })

  ipcMain.handle(IPC.captureListNative, () => NativeLoopback.listDevices())
  ipcMain.handle(IPC.captureStartNative, (_event, deviceId: unknown) =>
    native.start(typeof deviceId === 'string' ? deviceId : null, {
      onPcm: frames => window.send(IPC.capturePcm, frames),
      onStopped: reason => window.send(IPC.captureNativeStopped, reason)
    })
  )
  ipcMain.handle(IPC.captureStopNative, () => native.stop())
}
