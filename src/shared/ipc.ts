import type { AppSettings, BackgroundMode, PresetEntry, SettingsPatch } from './settings'
import type { AudioSourceInfo, EngineStatus } from './status'

/** 壁纸库条目 */
export interface WallpaperEntry {
  path: string
  name: string
  /** 缩略图（不是原图）：列表只带这个，原图按需用 wallpaper.load 读 */
  thumbUrl: string
}

export const IPC = {
  appInfo: 'app:info',
  settingsGet: 'settings:get',
  settingsPatch: 'settings:patch',
  settingsChanged: 'settings:changed',
  systemPowerResume: 'system:power-resume',
  /** 读取开机自启的实时状态 */
  systemAutoLaunchGet: 'system:auto-launch-get',
  /** 开关开机自启并返回实际结果 */
  systemAutoLaunchSet: 'system:auto-launch-set',
  /** 打开 Windows 的「启动应用」设置页 */
  systemOpenStartupSettings: 'system:open-startup-settings',
  /** 列出当前所有屏幕，供设置面板选择频谱铺在哪块屏 */
  systemDisplays: 'system:displays',
  windowMinimize: 'window:minimize',
  windowClose: 'window:close',
  windowSetBackgroundMode: 'window:set-background-mode',
  captureListNative: 'capture:list-native',
  captureStartNative: 'capture:start-native',
  captureStopNative: 'capture:stop-native',
  capturePcm: 'capture:pcm',
  captureNativeStopped: 'capture:native-stopped',
  /** 渲染进程上报指针是否落在可交互区域，主进程据此开关穿透 */
  windowSetInteractive: 'window:set-interactive',
  /** 渲染进程请求打开设置抽屉（托盘点"设置"时走这条） */
  windowOpenSettings: 'window:open-settings',
  /** 主进程把窗口可见状态广播给渲染进程 */
  windowVisibilityChanged: 'window:visibility-changed',
  /** 主进程把当前穿透/置顶状态广播给渲染进程（托盘改的） */
  windowFlagsChanged: 'window:flags-changed',
  /** 主进程推送当前媒体播放状态与歌词 */
  lyricsState: 'lyrics:state',
  /** 渲染进程请求立即刷新一次媒体状态 */
  lyricsRefresh: 'lyrics:refresh',
  /** 查询当前歌曲的歌词候选 */
  lyricsCandidates: 'lyrics:candidates',
  /** 为当前歌曲指定歌词文件 */
  lyricsPin: 'lyrics:pin',
  /** 清除当前歌曲的指定，恢复自动匹配 */
  lyricsUnpin: 'lyrics:unpin',
  /** 为当前歌曲保存单独的偏移 */
  lyricsSetOffset: 'lyrics:set-offset',
  /** 清除当前歌曲的单独偏移 */
  lyricsClearOffset: 'lyrics:clear-offset',
  /** 打开歌词目录 */
  lyricsOpenFolder: 'lyrics:open-folder',
  /** 手动选择歌词文件（播放器不支持 SMTC 时的兜底） */
  lyricsPickFile: 'lyrics:pick-file',
  /** 壁纸库：列出全部 */
  wallpaperList: 'wallpaper:list',
  /** 壁纸库：添加一张（弹出文件选择器） */
  wallpaperPick: 'wallpaper:pick',
  /** 壁纸库：读取指定路径的图片数据 */
  wallpaperLoad: 'wallpaper:load',
  /** 壁纸库：删除一张 */
  wallpaperRemove: 'wallpaper:remove',
  /** 选择歌词搜索目录（音乐文件夹），程序会递归扫描其中的 .lrc */
  lyricsPickDir: 'lyrics:pick-dir',
  /** 主窗口把引擎状态上报给主进程缓存，供独立设置窗口查询 */
  statusReport: 'status:report',
  /** 设置窗口查询主窗口最新引擎状态 */
  statusLatest: 'status:latest',
  /** 打开日志目录（用户提交 bug 时取日志） */
  logsOpenFolder: 'logs:open-folder',
  /** 查询日志目录路径与文件列表 */
  logsInfo: 'logs:info',
  /** 检查更新：只做版本比对，发现新版就打开下载页 */
  updateCheck: 'update:check',
  /** 把全部预设导出为 JSON 文件（弹出保存对话框） */
  presetsExport: 'presets:export',
  /** 从 JSON 文件导入预设（弹出打开对话框） */
  presetsImport: 'presets:import',
  /** 导出：主进程请求渲染进程截一张当前画面 */
  exportShot: 'export:shot',
  /** 导出：主进程请求开始/停止录制 */
  exportRecordToggle: 'export:record-toggle',
  /** 导出：渲染进程把数据交回主进程落盘 */
  exportSave: 'export:save',
  /** 导出：渲染进程上报录制状态，托盘菜单据此切换文案 */
  exportRecording: 'export:recording'
} as const

/** 推送给渲染进程的歌词负载 */
export interface LyricsPayload {
  /** 是否检测到正在播放的媒体 */
  active: boolean
  title: string
  artist: string
  /** 播放位置，毫秒 */
  positionMs: number
  durationMs: number
  /** playing / paused / stopped */
  status: string
  /**
   * 系统媒体服务状态。
   *
   * 'unavailable' 表示 SMTC 管理器都建不起来（服务挂死）。
   * 界面要据此给出准确提示，而不是笼统说"未检测到播放"。
   */
  smtc?: 'ok' | 'unavailable'
  /**
   * 这首歌生效的时间轴偏移（毫秒，正=提前）。
   * 主进程已经把「每首歌覆盖」解析进来，渲染层直接用，
   * 免得两边各算一遍 songKey 还要保证归一化一致。
   */
  offsetMs: number
  /**
   * 已匹配到的歌词行；null 表示没有歌词文件。
   *
   * 缺省表示「和上一次一样」：整份歌词只在换文件时推一次，
   * 之后每 250ms 的位置推送都不再携带它。
   */
  lines?: Array<{ time: number; text: string; words?: Array<{ time: number; text: string }> }> | null
  /** 命中的歌词文件名，便于用户排查 */
  file: string | null
}

/** 窗口内矩形，单位 DIP，原点在窗口左上角 */
export interface WindowRect {
  x: number
  y: number
  width: number
  height: number
}

/** 托盘与窗口之间需要保持一致的状态 */
export interface WindowFlags {
  alwaysOnTop: boolean
  mousePassthrough: boolean
  visible: boolean
}

/** 一块屏幕的概要，供设置面板选择频谱铺在哪块屏 */
export interface DisplayInfo {
  id: number
  /** 形如「屏幕 1 · 1920×1080」，主屏带后缀 */
  label: string
  isPrimary: boolean
}

export interface AppInfo {
  version: string
  /** 以模拟信号启动（开发/验证用），不捕获系统音频 */
  mock: boolean
  /** 每秒输出一次峰值，便于脱离界面验证链路 */
  debug: boolean
  /** 原生 WASAPI loopback 侧车是否可用 */
  nativeCapture: boolean
}

/** 原生采集流的参数：PCM 为单声道 float32，采样率等于设备混音格式 */
export interface NativeStreamInfo {
  sampleRate: number
  channels: number
  deviceId: string
  deviceName: string
}

/** preload 通过 contextBridge 暴露给渲染进程的唯一接口 */
export interface SpectrumApi {
  app: {
    info(): Promise<AppInfo>
  }
  settings: {
    get(): Promise<AppSettings>
    patch(patch: SettingsPatch): Promise<AppSettings>
    onChange(listener: (settings: AppSettings) => void): () => void
  }
  capture: {
    listNative(): Promise<AudioSourceInfo[]>
    startNative(deviceId: string | null): Promise<NativeStreamInfo>
    stopNative(): Promise<void>
    /** 单声道 float32 PCM 帧 */
    onPcm(listener: (frames: ArrayBuffer) => void): () => void
    onNativeStopped(listener: (reason: string) => void): () => void
  }
  system: {
    onPowerResume(listener: () => void): () => void
    /** 读取系统里真实的自启状态（可能与设置不一致） */
    autoLaunchState: () => Promise<{
      enabled: boolean
      command: string
      path: string
      args: string[]
      packaged: boolean
    }>
    /** 开关自启，返回是否成功 */
    setAutoLaunch: (enabled: boolean) => Promise<{ enabled: boolean }>
    /** 打开系统「启动应用」设置页 */
    openStartupSettings: () => Promise<void>
    /** 当前所有屏幕；id 是 Electron 的 display id */
    displays(): Promise<DisplayInfo[]>
  }
  wallpaper: {
    /** 列出壁纸库（新的在前） */
    list: () => Promise<WallpaperEntry[]>
    /** 添加一张；取消返回 null */
    pick: () => Promise<WallpaperEntry | null>
    /** 按路径读取图片数据；读不到返回 null */
    load: (path: string) => Promise<string | null>
    /** 删除一张 */
    remove: (path: string) => Promise<void>
  }
  lyrics: {
    /** 当前歌曲 + 已匹配文件 + 候选列表 */
    candidates(): Promise<{
      title: string
      artist: string
      current: string | null
      pinned: boolean
      /** 当前时间点应显示的歌词文本，用于面板内预览 */
      line: string | null
      candidates: { path: string; name: string; score: number }[]
    }>
    /** 为当前歌曲指定歌词文件 */
    pin(path: string): Promise<void>
    /** 清除指定，恢复自动匹配 */
    unpin(): Promise<void>
    /** 为当前歌曲保存单独的偏移（毫秒，正=提前） */
    setOffset(value: number): Promise<void>
    /** 清除当前歌曲的单独偏移 */
    clearOffset(): Promise<void>
    /** 订阅媒体状态与歌词；主进程每秒推送一次 */
    onState(listener: (payload: LyricsPayload) => void): () => void
    /** 手动触发一次刷新（切换歌词目录后立即生效） */
    refresh(): Promise<void>
    /** 打开歌词目录，方便用户放入 .lrc 文件 */
    openFolder(): Promise<void>
    /** 手动选择歌词文件；返回选中的绝对路径，取消则返回 null */
    pickFile(): Promise<string | null>
    /** 选择歌词搜索目录；返回目录路径，取消则返回 null */
    pickDir(): Promise<string | null>
  }

  status: {
    /** 主窗口上报引擎状态（单向，主进程缓存最新一份） */
    report(status: EngineStatus): void
    /** 设置窗口查询最新状态；主窗口还没上报过则返回 null */
    latest(): Promise<EngineStatus | null>
  }

  logs: {
    /** 打开日志目录 */
    openFolder(): Promise<void>
    /** 日志目录路径与现有文件 */
    info(): Promise<{ dir: string; files: string[] }>
  }

  presets: {
    /** 导出全部预设为 JSON 文件；返回写入的路径，用户取消返回 null */
    exportAll(): Promise<string | null>
    /** 从 JSON 文件导入；返回校验后的预设条目，取消或读不出内容返回空数组 */
    importAll(): Promise<PresetEntry[]>
  }

  update: {
    /** 检查更新；返回最新版本号或 null（无可用更新源时不联网） */
    check(): Promise<{ latest: string | null; url: string | null }>
  }

  exporter: {
    /** 主进程（托盘菜单）请求截一张当前画面 */
    onShot(listener: () => void): () => void
    /** 主进程请求开始/停止录制 */
    onRecordToggle(listener: () => void): () => void
    /** 把数据交回主进程落盘；返回保存路径，失败返回 null */
    save(data: ArrayBuffer, ext: 'png' | 'webm'): Promise<string | null>
    /** 上报录制状态，托盘菜单据此切换「开始/停止」 */
    reportRecording(recording: boolean): void
  }

  window: {
    minimize(): void
    close(): void
    /** 切换系统级背景材质（仅 Windows 11 生效，其他平台静默忽略） */
    setBackgroundMode(mode: BackgroundMode): Promise<void>
    /**
     * 上报窗口内"真正可交互的控件矩形"（DIP，原点在窗口左上角）。
     * 主进程按光标是否落在其中决定窗口是否接收点击；空数组表示整窗穿透。
     */
    setInteractive(rects: WindowRect[]): Promise<void>
    /** 订阅主进程推来的窗口状态（托盘改动、显示/隐藏） */
    onFlags(listener: (flags: WindowFlags) => void): () => void
    /** 订阅"打开设置"指令（托盘点设置） */
    onOpenSettings(listener: () => void): () => void
    /** 请求打开独立设置窗口 */
    openSettings(): Promise<void>
  }
}
