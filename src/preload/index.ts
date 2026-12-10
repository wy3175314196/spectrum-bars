import { contextBridge, ipcRenderer } from 'electron'
import type { LyricsPayload, SpectrumApi, WindowFlags } from '../shared/ipc'
import { IPC } from '../shared/ipc'
import type { AppSettings } from '../shared/settings'
import type { AudioSourceInfo } from '../shared/status'

const api: SpectrumApi = {
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    patch: patch => ipcRenderer.invoke(IPC.settingsPatch, patch),
    onChange: listener => {
      const handler = (_event: Electron.IpcRendererEvent, settings: AppSettings): void => listener(settings)
      ipcRenderer.on(IPC.settingsChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.settingsChanged, handler)
      }
    }
  },
  capture: {
    listNative: () => ipcRenderer.invoke(IPC.captureListNative) as Promise<AudioSourceInfo[]>,
    startNative: deviceId => ipcRenderer.invoke(IPC.captureStartNative, deviceId),
    stopNative: () => ipcRenderer.invoke(IPC.captureStopNative),
    onPcm: listener => {
      const handler = (_event: Electron.IpcRendererEvent, frames: ArrayBuffer): void => listener(frames)
      ipcRenderer.on(IPC.capturePcm, handler)
      return () => {
        ipcRenderer.removeListener(IPC.capturePcm, handler)
      }
    },
    onNativeStopped: listener => {
      const handler = (_event: Electron.IpcRendererEvent, reason: string): void => listener(reason)
      ipcRenderer.on(IPC.captureNativeStopped, handler)
      return () => {
        ipcRenderer.removeListener(IPC.captureNativeStopped, handler)
      }
    }
  },
  system: {
    autoLaunchState: () => ipcRenderer.invoke(IPC.systemAutoLaunchGet),
    setAutoLaunch: (enabled: boolean) => ipcRenderer.invoke(IPC.systemAutoLaunchSet, enabled),
    openStartupSettings: () => ipcRenderer.invoke(IPC.systemOpenStartupSettings),
    displays: () => ipcRenderer.invoke(IPC.systemDisplays),
    onPowerResume: listener => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC.systemPowerResume, handler)
      return () => {
        ipcRenderer.removeListener(IPC.systemPowerResume, handler)
      }
    }
  },
  wallpaper: {
    list: () => ipcRenderer.invoke(IPC.wallpaperList),
    pick: () => ipcRenderer.invoke(IPC.wallpaperPick),
    load: (path: string) => ipcRenderer.invoke(IPC.wallpaperLoad, path),
    remove: (path: string) => ipcRenderer.invoke(IPC.wallpaperRemove, path)
  },
  lyrics: {
    candidates: () => ipcRenderer.invoke(IPC.lyricsCandidates),
    pin: (path: string) => ipcRenderer.invoke(IPC.lyricsPin, path),
    unpin: () => ipcRenderer.invoke(IPC.lyricsUnpin),
    setOffset: (value: number) => ipcRenderer.invoke(IPC.lyricsSetOffset, value),
    clearOffset: () => ipcRenderer.invoke(IPC.lyricsClearOffset),
    onState: listener => {
      const handler = (_event: Electron.IpcRendererEvent, payload: LyricsPayload): void => listener(payload)
      ipcRenderer.on(IPC.lyricsState, handler)
      return () => {
        ipcRenderer.removeListener(IPC.lyricsState, handler)
      }
    },
    refresh: () => ipcRenderer.invoke(IPC.lyricsRefresh),
    openFolder: () => ipcRenderer.invoke(IPC.lyricsOpenFolder),
    pickFile: () => ipcRenderer.invoke(IPC.lyricsPickFile),
    pickDir: () => ipcRenderer.invoke(IPC.lyricsPickDir)
  },

  status: {
    report: (status: unknown) => ipcRenderer.send(IPC.statusReport, status),
    latest: () => ipcRenderer.invoke(IPC.statusLatest)
  },

  logs: {
    openFolder: () => ipcRenderer.invoke(IPC.logsOpenFolder),
    info: () => ipcRenderer.invoke(IPC.logsInfo)
  },

  presets: {
    exportAll: () => ipcRenderer.invoke(IPC.presetsExport),
    importAll: () => ipcRenderer.invoke(IPC.presetsImport)
  },

  update: {
    check: () => ipcRenderer.invoke(IPC.updateCheck)
  },

  exporter: {
    onShot: listener => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC.exportShot, handler)
      return () => {
        ipcRenderer.removeListener(IPC.exportShot, handler)
      }
    },
    onRecordToggle: listener => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC.exportRecordToggle, handler)
      return () => {
        ipcRenderer.removeListener(IPC.exportRecordToggle, handler)
      }
    },
    save: (data, ext) => ipcRenderer.invoke(IPC.exportSave, data, ext),
    reportRecording: recording => ipcRenderer.send(IPC.exportRecording, recording)
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.windowMinimize),
    close: () => ipcRenderer.send(IPC.windowClose),
    setBackgroundMode: mode => ipcRenderer.invoke(IPC.windowSetBackgroundMode, mode),
    setInteractive: interactive => ipcRenderer.invoke(IPC.windowSetInteractive, interactive),
    onFlags: listener => {
      const handler = (_event: Electron.IpcRendererEvent, flags: WindowFlags): void => listener(flags)
      ipcRenderer.on(IPC.windowFlagsChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.windowFlagsChanged, handler)
      }
    },
    onOpenSettings: listener => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC.windowOpenSettings, handler)
      return () => {
        ipcRenderer.removeListener(IPC.windowOpenSettings, handler)
      }
    },
    openSettings: () => ipcRenderer.invoke(IPC.windowOpenSettings)
  }
}

contextBridge.exposeInMainWorld('spectrum', api)
