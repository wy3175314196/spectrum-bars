import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, ipcMain, Notification, screen, shell } from 'electron'
import type { LyricsPayload } from '../shared/ipc'
import { IPC } from '../shared/ipc'
import { findCurrentLine } from '../shared/lyrics/lrc'
import type { EngineStatus } from '../shared/status'
import { registerLoopbackSession } from './capture/LoopbackSession'
import { NativeLoopback } from './capture/NativeLoopback'
import { registerSystemIpc } from './ipc/register'
import { initLogs, listLogs, logLine, logsDir, teeConsole } from './logging'
import { registerPresetsIpc } from './settings/presetsIpc'
import { SettingsRepository } from './settings/SettingsRepository'
import { registerSettingsIpc } from './settings/settingsIpc'
import { isLockStale, killStaleInstances } from './singleInstance'
import { shouldRevealOnSecondInstance } from './startup'
import { AutoLaunch } from './system/AutoLaunch'
import { exportDir, saveExport } from './system/Export'
import {
  findExistingLyricFile,
  importKugouLyrics,
  syncKugouSong,
  watchKugouLyrics
} from './system/KugouLyrics'
import {
  findLyricFile,
  listLyricCandidates,
  loadLyricsFromFile,
  lyricsDir,
  MediaWatcher,
  migrateLegacyLyrics,
  songKey
} from './system/MediaWatcher'
import { fetchLyrics } from './system/OnlineLyrics'
import { registerPowerEvents } from './system/PowerEvents'
import { AppTray } from './system/Tray'
import { addWallpaper, listWallpapers, readWallpaper, removeWallpaper } from './system/Wallpaper'
import { MainWindow } from './window/MainWindow'
import { SettingsWindow } from './window/SettingsWindow'

const isMock = process.env.SPECTRUM_MOCK === '1' || process.argv.includes('--mock')

let mainWindow: MainWindow | null = null
let tray: AppTray | null = null

/**
 * 更新检查的版本清单地址。
 *
 * 留空表示**不联网检查** —— 目前没有自建发布源，随便指一个地址只会让用户
 * 看到一个永远失败的功能。等有了发布页，把它指向返回
 * {"version":"x.y.z","url":"下载页"} 的 JSON 即可生效。
 */
const UPDATE_FEED_URL = ''

/** 歌词调试日志的节流时间戳（探测频率提高后，逐条打会把日志刷爆） */
let lastLyricsLogAt = 0

/** 上一次的 active，用于捕捉闪烁 */
let lastActiveState = false

function bootstrap(): void {
  initLogs()
  teeConsole()
  logLine('main', `启动 version=${app.getVersion()} packaged=${app.isPackaged}`)
  const settings = new SettingsRepository()
  const autoLaunch = new AutoLaunch()

  // 渲染后端诊断：判断 Canvas 2D 走 GPU 还是 CPU 光栅化，决定优化方向。
  //
  // 必须延迟读：启动瞬间 getGPUFeatureStatus() 返回的是未初始化的占位值
  // （三项全报 disabled_software），据此会得出"软件渲染"的错误结论。
  // 窗口起来后再读才是真实状态。
  if (process.env.SPECTRUM_DEBUG === '1') {
    const dumpGpu = (tag: string): void => {
      const status = app.getGPUFeatureStatus() as unknown as Record<string, string>
      const keys = [
        'gpu_compositing',
        'rasterization',
        'canvas',
        'canvas_oop_rasterization',
        'webgl',
        'webgl2',
        'vulkan'
      ]
      const parts = keys.filter(k => status[k]).map(k => `${k}=${status[k]}`)
      console.info(`[gpu] ${tag} ${parts.join(' ')}`)
    }
    setTimeout(() => dumpGpu('就绪后'), 3000)
    void app
      .getGPUInfo('basic')
      .then(info => {
        const g = info as { gpuDevice?: Array<{ vendorId?: number; deviceId?: number }> }
        const dev = g.gpuDevice?.[0]
        console.info(
          `[gpu] device vendorId=0x${(dev?.vendorId ?? 0).toString(16)} deviceId=0x${(dev?.deviceId ?? 0).toString(16)}`
        )
      })
      .catch((err: unknown) => console.warn('[gpu] 读取 GPU 信息失败', err))
  }

  // Windows 上不设 AppUserModelId，任务栏/通知的分组与图标会错
  app.setAppUserModelId('com.spectrumbars.app')

  // 以系统实际状态为准，避免用户在任务管理器里禁用自启后开关仍显示为开
  void autoLaunch.isEnabled().then(actual => {
    if (actual !== settings.get().system.autoLaunch) settings.patch({ system: { autoLaunch: actual } })
  })

  registerLoopbackSession()
  ipcMain.handle(IPC.appInfo, () => ({
    version: app.getVersion(),
    mock: isMock,
    debug: process.env.SPECTRUM_DEBUG === '1' || Boolean(process.env.SPECTRUM_SMOKE_SHOT),
    nativeCapture: NativeLoopback.executablePath() !== null
  }))

  const initial = settings.get()
  mainWindow = new MainWindow({
    // 自启时也直接显示频谱：用户要的是开机就能看到画面，
    // 不再静默驻留托盘（--autostart 仍只用于标记来源，不影响是否显示）
    silent: false,
    alwaysOnTop: initial.system.alwaysOnTop,
    mousePassthrough: initial.system.mousePassthrough,
    locked: initial.system.locked,
    displayId: initial.system.displayId
  })

  const window = mainWindow

  registerSettingsIpc(settings, autoLaunch)
  registerPresetsIpc(settings)
  const native = new NativeLoopback()
  registerSystemIpc(window, native)
  registerPowerEvents(window)

  // 设置面板要列出屏幕让用户选「频谱铺在哪块屏」
  ipcMain.handle(IPC.systemDisplays, () => {
    const primary = screen.getPrimaryDisplay()
    return screen.getAllDisplays().map((display, index) => ({
      id: display.id,
      label: `屏幕 ${index + 1} · ${display.bounds.width}×${display.bounds.height}${display.id === primary.id ? '（主屏）' : ''}`,
      isPrimary: display.id === primary.id
    }))
  })

  // 歌词：主进程轮询 SMTC 拿播放位置，按歌名匹配本地 LRC，再推给渲染进程
  /*
   * SMTC 挂死时的兜底。
   *
   * SMTC 的 RequestAsync 会通过各媒体应用进程中转，对方无响应时
   * 可能**永久不返回**（实测 20 秒仍未完成）。这时拿不到任何歌名与进度，
   * 歌词就完全不会出现。
   *
   * 兜底策略：监听渲染进程上报的音频能量，只要系统确实在出声，
   * 就用本地时钟顶着，配合用户手动指定的歌词文件照常滚动。
   * 精度不如 SMTC，但总比一片空白好，而且不需要用户改系统设置。
   */
  let latestStatus: EngineStatus | null = null
  let fallbackStartAt = 0
  let fallbackPlaying = false
  /** 上一次推给渲染进程的歌词对象；同一个对象不重发 lines */
  let lastSentLyrics: { doc: { lines: unknown }; file: string } | null = null

  const fakeLyrics = process.env.SPECTRUM_FAKE_LYRICS === '1'
  /*
   * 在线歌词：本地找不到时才去酷狗查一次，下载到的存进本地歌词目录。
   *
   * 同一首歌 10 分钟内不重试 —— 接口是非官方的，失败了反复打过去只会更糟；
   * 成功下载的文件会留在本地，之后走本地匹配，不再联网。
   */
  const onlineTried = new Map<string, number>()
  const ONLINE_RETRY_MS = 10 * 60 * 1000
  const safeFileName = (value: string): string => value.replace(/[/:*?"<>|]/g, '_').trim()
  const tryOnlineLyrics = async (title: string, artist: string, durationMs: number): Promise<void> => {
    const key = songKey(title, artist)
    const last = onlineTried.get(key)
    if (last !== undefined && Date.now() - last < ONLINE_RETRY_MS) return
    onlineTried.set(key, Date.now())
    try {
      const label = artist ? `${artist} - ${title}` : title
      // 本地已经有同一首歌（只是歌手写法不同）就别再下一份，否则会多出一个文件
      if (findExistingLyricFile(lyricsDir(), label)) return
      const text = await fetchLyrics(title, artist, durationMs)
      if (!text) return
      const file = join(lyricsDir(), `${safeFileName(label)}.lrc`)
      writeFileSync(file, text, 'utf8')
      logLine('lyrics', `在线下载歌词 → ${file}`)
      // 让下一轮轮询重新匹配：下载到的文件按「歌手 - 歌名」命名，评分最高
      media.reloadLyrics()
    } catch (err) {
      console.warn('[lyrics] 在线获取歌词失败', err)
    }
  }

  /*
   * 酷狗本地歌词同步：开启后先做一次全量导入，再常驻监听新下载的歌词。
   *
   * 酷狗是播放之后才把歌词下到缓存里的，所以除了监听，换歌时还会立刻查一次，
   * 已经缓存过的歌不用等监听器的防抖。
   */
  let kugouStop: (() => void) | null = null
  let kugouImporting = false
  const kugouSongTried = new Map<string, number>()
  const KUGOU_SONG_RETRY_MS = 5000
  const trySyncKugouSong = (title: string, artist: string): void => {
    const key = songKey(title, artist)
    const last = kugouSongTried.get(key)
    if (last !== undefined && Date.now() - last < KUGOU_SONG_RETRY_MS) return
    kugouSongTried.set(key, Date.now())
    // 覆盖模式：本地那份可能是之前在线接口写进来的同名歌曲
    if (syncKugouSong(title, artist, lyricsDir())) {
      logLine('lyrics', `酷狗歌词已同步：${artist ? `${artist} - ` : ''}${title}`)
      media.reloadLyrics()
    }
  }
  const applyKugouSync = (enabled: boolean): void => {
    if (!enabled) {
      kugouStop?.()
      kugouStop = null
      return
    }
    if (kugouStop) return
    const target = lyricsDir()
    if (!kugouImporting) {
      kugouImporting = true
      void importKugouLyrics(target)
        .then(stats => {
          logLine(
            'lyrics',
            `酷狗歌词全量导入：新增 ${stats.imported}，已存在 ${stats.skipped}，失败 ${stats.failed}`
          )
          media.reloadLyrics()
        })
        .catch((err: unknown) => console.warn('[lyrics] 酷狗歌词导入失败', err))
        .finally(() => {
          kugouImporting = false
        })
    }
    kugouStop = watchKugouLyrics(target, file => {
      logLine('lyrics', `酷狗新歌词已导入：${file}`)
      media.reloadLyrics()
    })
  }

  const media = new MediaWatcher((state, lyrics) => {
    // 假歌词调试时不能让真实探测的推送（没有媒体，active=false）把演示内容冲掉：
    // 两条流都按 250ms 推，交替覆盖会让歌词画布一直在清屏与绘制之间闪
    if (fakeLyrics) return
    if (!lyrics && state.active && state.title) {
      if (settings.get().lyrics.kugouSync) trySyncKugouSong(state.title, state.artist)
      if (settings.get().lyrics.online) void tryOnlineLyrics(state.title, state.artist, state.durationMs)
    }
    let active = state.active
    let status = state.status
    let positionMs = state.positionMs

    if (state.smtc === 'unavailable') {
      const energy = latestStatus?.energy ?? 0
      const hasSound = energy > 0.02
      if (hasSound && lyrics) {
        if (!fallbackPlaying) {
          fallbackPlaying = true
          fallbackStartAt = Date.now()
        }
        active = true
        status = 'Playing'
        positionMs = Date.now() - fallbackStartAt
      } else if (fallbackPlaying) {
        // 声音停了：停在当前位置，等下一段
        positionMs = Date.now() - fallbackStartAt
        fallbackPlaying = false
      }
    }

    /*
     * 歌词行只在换文件时重发。
     *
     * 媒体状态每 250ms 推一次，而一份歌词动辄上百行：
     * 每次都把整份 lines 结构化克隆过去，既白占 IPC，也让渲染进程反复重建。
     * MediaWatcher 命中缓存时返回的是同一个对象，据此判断「有没有变」。
     */
    const lyricsChanged = lyrics !== lastSentLyrics
    lastSentLyrics = lyrics

    const payload: LyricsPayload = {
      active,
      title: state.title,
      artist: state.artist,
      positionMs,
      durationMs: state.durationMs,
      status,
      smtc: state.smtc,
      // 每首歌的偏移优先：不同 LRC 的基准不一致，全局偏移对不上全部
      offsetMs:
        settings.get().lyrics.offsetOverrides[songKey(state.title, state.artist)] ??
        settings.get().lyrics.offsetMs,
      lines: lyrics ? (lyricsChanged ? lyrics.doc.lines : undefined) : null,
      file: lyrics ? lyrics.file : null
    }
    if (lastActiveState !== state.active) {
      console.info(`[lyrics] active ${lastActiveState} -> ${state.active} title="${state.title}"`)
      lastActiveState = state.active
    }
    if (process.env.SPECTRUM_DEBUG === '1') {
      // 探测每 250ms 一次，逐次打日志会把文件刷爆；
      // 状态推送照旧，只把"写日志"节流到每秒一次。
      const now = Date.now()
      if (now - lastLyricsLogAt >= 1000) {
        lastLyricsLogAt = now
        console.info(
          `[lyrics] active=${active} play=${status} smtc=${state.smtc} src=${state.source || '-'} title="${state.title}" pos=${(positionMs / 1000).toFixed(1)}s ` +
            `lines=${lyrics ? lyrics.doc.lines.length : 0} file=${payload.file ? 'yes' : 'no'} energy=${(latestStatus?.energy ?? 0).toFixed(2)}`
        )
      }
    }
    window.send(IPC.lyricsState, payload)
  })
  /*
   * 调试用假歌词。
   *
   * 有些播放器（或某些系统状态）拿不到 SMTC 会话，本地又没有可以
   * 播给系统识别的音频，此时无法验证歌词排版。打开这个开关会持续
   * 推送一份带时间轴的假歌词，专门用来调样式。
   *
   *   启动前设置 SPECTRUM_FAKE_LYRICS=1
   *
   * 默认关闭，不影响正常使用。
   */
  if (fakeLyrics) {
    const DEMO = [
      '夜色落在窗台上',
      '风把旧梦吹得很轻',
      '我数着远处的灯',
      '一盏两盏都像你',
      '雨水沿着玻璃往下走',
      '把这座城市擦成模糊的影',
      '如果时间可以倒流',
      '我想停在那个路口',
      '你说过的每句话',
      '都还在耳边打转',
      '像一段循环的旋律',
      '怎么也停不下来',
      '我把心事折成纸船',
      '放进午夜的河',
      '让它替我走完',
      '那些没说出口的告白'
    ]
    const demoLines = DEMO.map((text, i) => ({ time: i * 3000, text }))
    const startedAt = Date.now()
    setInterval(() => {
      const pos = Date.now() - startedAt
      window.send(IPC.lyricsState, {
        active: true,
        title: '演示曲目',
        artist: '本地调试',
        positionMs: pos,
        durationMs: demoLines.length * 3000,
        status: 'Playing',
        offsetMs: 0,
        lines: demoLines,
        file: 'demo.lrc'
      } satisfies LyricsPayload)
    }, 250)
    logLine('lyrics', '已启用假歌词调试模式')
  }
  // 把实际使用的歌词目录写进日志：出问题时一眼能看出程序在找哪儿
  logLine('lyrics', `歌词目录 = ${lyricsDir()}`)
  /*
   * 壁纸自愈：只在「路径有值但文件已经不在了」时才修。
   *
   * 这里踩过一个反直觉的坑：早先的条件是 `!customImage`，
   * 于是用户主动选了「透明」之后，重启又会被自动装回一张壁纸 ——
   * 因为程序分辨不出「用户不要」和「路径丢了」，一律当成后者。
   *
   * 现在把 null 视为用户的明确选择，原样保留；
   * 只有指向一个不存在的文件时才说明记录坏了，那才需要修。
   */
  {
    const current = settings.get().appearance.background.customImage
    if (current && !existsSync(current)) {
      const all = listWallpapers()
      const replacement = all[0]?.path ?? null
      settings.patch({ appearance: { background: { customImage: replacement } } })
      logLine('wallpaper', replacement ? `壁纸文件丢失，已改用 ${all[0].name}` : '壁纸文件丢失，已切回透明')
    }
  }

  const migrated = migrateLegacyLyrics()
  if (migrated.copied > 0) {
    logLine('lyrics', `已从旧目录迁移 ${migrated.copied} 个歌词文件到程序目录`)
  }
  media.configureLyrics(initial.lyrics.searchDirs, initial.lyrics.overrides)
  media.start()

  // 独立设置窗口：从托盘打开
  const settingsWindow = new SettingsWindow()
  // 先同步一次，保证首次打开设置窗口就是用户上次设定的透明度
  settingsWindow.setOpacity(settings.get().system.settingsOpacity)
  // 测试钩子：启动即打开设置窗口，便于自动化验证（不影响正常使用）
  if (process.env.SPECTRUM_OPEN_SETTINGS === '1') {
    setTimeout(() => settingsWindow.open(), 1500)
  }
  // 主窗口上报的最新引擎状态，供设置窗口查询（它没有自己的 Engine）
  ipcMain.on(IPC.statusReport, (_event, status: EngineStatus) => {
    latestStatus = status
  })
  ipcMain.handle(IPC.statusLatest, () => latestStatus)
  // 主窗口顶部的齿轮按钮：打开独立设置窗口
  ipcMain.handle(IPC.windowOpenSettings, () => {
    if (process.env.SPECTRUM_DEBUG === '1') console.info('[settings] 收到打开设置请求')
    settingsWindow.open()
  })

  // 日志：给用户一个"出问题就交这个"的入口
  ipcMain.handle(IPC.logsOpenFolder, async () => {
    await shell.openPath(logsDir())
  })
  ipcMain.handle(IPC.logsInfo, () => ({ dir: logsDir(), files: listLogs() }))

  // 检查更新：只做版本比对，不下载、不自替换。
  // 便携版自替换很容易把用户环境搞坏，交给浏览器下载最稳。
  ipcMain.handle(IPC.updateCheck, async () => {
    const current = app.getVersion()
    if (!UPDATE_FEED_URL) {
      logLine('update', `未配置更新源，当前版本 ${current}`)
      return { latest: null, url: null }
    }
    try {
      const res = await fetch(UPDATE_FEED_URL, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { version?: string; url?: string }
      const latest = typeof data.version === 'string' ? data.version : null
      const url = typeof data.url === 'string' ? data.url : null
      logLine('update', `当前 ${current} 远端 ${latest ?? '未知'}`)
      // 简单比较：远端版本与当前不同就当作有新版本，避免自己实现 semver
      return { latest: latest && latest !== current ? latest : null, url }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      logLine('update', `检查更新失败：${message}`)
      return { latest: null, url: null }
    }
  })

  ipcMain.handle(IPC.lyricsRefresh, () => {
    // 重建索引并清缓存，下一轮轮询会按当前歌名重新匹配
    media.reloadLyrics()
  })

  // 歌词匹配面板：把"机器认为最像的若干个文件"摊开给用户挑。
  // 自动匹配不可能百分百准确（同名 Live/翻唱、播放器把歌名拼上后缀），
  // 所以既要能看当前匹配到了什么，也要能一键改成对的。
  ipcMain.handle(IPC.lyricsCandidates, () => {
    const state = media.state
    const cfg = settings.get().lyrics
    const pinned = cfg.overrides[songKey(state.title, state.artist)]
    const current = findLyricFile(state.title, state.artist, cfg.searchDirs, cfg.overrides)
    // 预览当前应该显示的那一句：不用挪开设置窗口就能确认歌词是否在工作
    let line: string | null = null
    const loaded = loadLyricsFromFile(current)
    if (loaded) {
      const idx = findCurrentLine(loaded.doc.lines, state.positionMs + cfg.offsetMs)
      line = idx >= 0 ? loaded.doc.lines[idx].text : null
    }
    return {
      title: state.title,
      artist: state.artist,
      current,
      pinned: Boolean(pinned && existsSync(pinned)),
      line,
      smtc: state.smtc,
      sessions: state.source ? 1 : 0,
      candidates: listLyricCandidates(state.title, state.artist, cfg.searchDirs)
    }
  })
  ipcMain.handle(IPC.lyricsPin, (_event, rawPath: unknown) => {
    if (typeof rawPath !== 'string' || !rawPath) return
    if (!existsSync(rawPath) || !/\.lrc$/i.test(rawPath)) return
    const state = media.state
    if (!state.title) return
    const key = songKey(state.title, state.artist)
    settings.patch({ lyrics: { overrides: { [key]: rawPath } } })
    logLine('lyrics', `手动指定 lyrics for "${state.title}": ${rawPath}`)
  })
  ipcMain.handle(IPC.lyricsClearOffset, () => {
    const state = media.state
    if (!state.title) return
    const key = songKey(state.title, state.artist)
    const next = { ...settings.get().lyrics.offsetOverrides }
    delete next[key]
    settings.patch({ lyrics: { offsetOverrides: next } })
    logLine('lyrics', `清除单曲偏移 "${state.title}"`)
  })
  ipcMain.handle(IPC.lyricsSetOffset, (_event, raw: unknown) => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return
    const state = media.state
    if (!state.title) return
    const clamped = Math.max(-15000, Math.min(15000, Math.round(raw)))
    const key = songKey(state.title, state.artist)
    settings.patch({ lyrics: { offsetOverrides: { [key]: clamped } } })
    logLine('lyrics', `单曲偏移 "${state.title}" = ${clamped}ms`)
  })
  ipcMain.handle(IPC.lyricsUnpin, () => {
    const state = media.state
    if (!state.title) return
    const key = songKey(state.title, state.artist)
    const next = { ...settings.get().lyrics.overrides }
    delete next[key]
    settings.patch({ lyrics: { overrides: next } })
    logLine('lyrics', `清除手动指定 "${state.title}"`)
  })
  ipcMain.handle(IPC.lyricsOpenFolder, async () => {
    const dir = lyricsDir()
    await shell.openPath(dir)
  })
  ipcMain.handle(IPC.wallpaperList, () => listWallpapers())
  ipcMain.handle(IPC.wallpaperPick, async () => {
    const entry = await addWallpaper()
    if (!entry) return null
    // 加进来就顺手换上，符合「点添加就是想用它」的直觉
    settings.patch({ appearance: { background: { customImage: entry.path } } })
    logLine('wallpaper', `添加壁纸 ${entry.name}`)
    return entry
  })
  ipcMain.handle(IPC.wallpaperLoad, (_e, path: unknown) => {
    if (typeof path !== 'string') return null
    return readWallpaper(path)
  })
  ipcMain.handle(IPC.wallpaperRemove, (_e, path: unknown) => {
    if (typeof path !== 'string') return
    removeWallpaper(path)
    // 删的正是当前这张，就清空选择
    if (settings.get().appearance.background.customImage === path) {
      settings.patch({ appearance: { background: { customImage: null } } })
    }
    logLine('wallpaper', `删除壁纸 ${path}`)
  })

  ipcMain.handle(IPC.lyricsPickFile, async () => {
    const result = await dialog.showOpenDialog({
      title: '为当前歌曲选择歌词文件',
      filters: [{ name: 'LRC 歌词', extensions: ['lrc'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]

    /*
     * 指定的是「这首歌」的歌词，不是全局。
     *
     * 早先这里写进 manualFile（全局），后果是：为 A 歌手动指定之后，
     * 切到 B 歌仍然显示 A 的歌词 —— 因为全局优先级高于一切自动匹配。
     * 现在统一写进 overrides（键是歌名+歌手），换歌自然换歌词。
     *
     * 没有识别到歌曲时无法绑定，直接返回 null 让界面给出提示。
     */
    const state = media.state
    if (!state.title) return null
    const key = songKey(state.title, state.artist)
    settings.patch({
      lyrics: {
        overrides: { ...settings.get().lyrics.overrides, [key]: picked },
        enabled: true
      }
    })
    return picked
  })
  ipcMain.handle(IPC.lyricsPickDir, async () => {
    const result = await dialog.showOpenDialog({
      title: '选择歌词搜索目录（音乐文件夹）',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    const current = settings.get().lyrics.searchDirs
    if (!current.includes(picked)) {
      void settings.patch({ lyrics: { searchDirs: [...current, picked], enabled: true } })
    }
    return picked
  })

  // 抽屉里的开关与托盘菜单改的是同一份设置，主进程据此同步窗口
  // 只对真正变化的项发原生调用：置顶/穿透/锁定每次都会重放一遍系统窗口 API
  // （含 setFocusable），拖任意滑块都重放会打断主窗口焦点，也白占主线程
  let lastAlwaysOnTop = settings.get().system.alwaysOnTop
  let lastMousePassthrough = settings.get().system.mousePassthrough
  let lastLocked = settings.get().system.locked
  let lastSettingsOpacity = settings.get().system.settingsOpacity
  let lastDisplayId = settings.get().system.displayId
  settings.onChange(next => {
    if (next.system.alwaysOnTop !== lastAlwaysOnTop) {
      lastAlwaysOnTop = next.system.alwaysOnTop
      window.setAlwaysOnTop(next.system.alwaysOnTop)
    }
    if (next.system.mousePassthrough !== lastMousePassthrough) {
      lastMousePassthrough = next.system.mousePassthrough
      window.setMousePassthrough(next.system.mousePassthrough)
    }
    if (next.system.locked !== lastLocked) {
      lastLocked = next.system.locked
      window.setLocked(next.system.locked)
    }
    if (next.system.settingsOpacity !== lastSettingsOpacity) {
      lastSettingsOpacity = next.system.settingsOpacity
      settingsWindow.setOpacity(next.system.settingsOpacity)
    }
    if (next.system.displayId !== lastDisplayId) {
      lastDisplayId = next.system.displayId
      window.setDisplay(next.system.displayId)
    }
    media.configureLyrics(next.lyrics.searchDirs, next.lyrics.overrides)
    if (next.lyrics.kugouSync !== lastKugouSync) {
      lastKugouSync = next.lyrics.kugouSync
      applyKugouSync(next.lyrics.kugouSync)
    }
  })
  // 启动时按当前设置决定要不要开同步
  let lastKugouSync = false
  applyKugouSync(settings.get().lyrics.kugouSync)
  lastKugouSync = settings.get().lyrics.kugouSync

  // 导出：渲染进程把截图/录屏数据交回来落盘，录制状态由渲染进程上报
  let recording = false
  ipcMain.on(IPC.exportRecording, (_event, value: unknown) => {
    recording = value === true
  })
  ipcMain.handle(IPC.exportSave, (_event, data: unknown, ext: unknown) => {
    const file = saveExport(data, ext)
    if (!file) return null
    logLine('export', `已保存 ${file}`)
    if (Notification.isSupported()) {
      const toast = new Notification({ title: '频谱条', body: `已保存到 ${file}` })
      toast.on('click', () => shell.showItemInFolder(file))
      toast.show()
    }
    return file
  })

  tray = new AppTray({
    visible: () => window.visible,
    alwaysOnTop: () => settings.get().system.alwaysOnTop,
    mousePassthrough: () => settings.get().system.mousePassthrough,
    locked: () => settings.get().system.locked,
    recording: () => recording,
    toggleVisible: () => window.toggleVisible(),
    setAlwaysOnTop: on => void settings.patch({ system: { alwaysOnTop: on } }),
    setMousePassthrough: on => void settings.patch({ system: { mousePassthrough: on } }),
    setLocked: on => void settings.patch({ system: { locked: on } }),
    saveShot: () => window.send(IPC.exportShot),
    toggleRecording: () => window.send(IPC.exportRecordToggle),
    openExportFolder: () => void shell.openPath(exportDir()),
    openSettings: () => {
      // 设置已经是独立窗口，不需要动主窗口的锁定状态：
      // 主窗口即使 focusable=false、处于锁定，设置窗口也能正常获得焦点。
      settingsWindow.open()
    },
    quit: () => {
      app.quit()
    }
  })

  const trayReady = tray.create(app.isPackaged)
  if (!trayReady) {
    // 托盘失败不能导致"既没窗口也没托盘"：回退到显示窗口
    console.warn('[main] 托盘不可用，回退到窗口模式')
    window.show()
  }

  app.on('before-quit', () => {
    // 先解除锁定守卫：否则 locked 状态下 close 会被拦下，程序关不掉；
    // 而窗口一旦被销毁，守卫里的 show() 就会抛 "Object has been destroyed"。
    window.beginQuit()
    // 常驻探测进程必须显式结束：它是独立子进程，
    // 主进程退出后 Windows 不会替我们回收，会留下一个 powershell.exe。
    media.stop()
    // 侧车是独立子进程，主进程退出后 Windows 不会替我们回收
    native.stop()
    settings.flush()
    tray?.destroy()
    settingsWindow.destroy()
    window.dispose()
  })

  scheduleSmokeShot(window, settingsWindow)
}

/**
 * 冒烟验证：SPECTRUM_SMOKE_SHOT=<png 路径> 时，延时（可先执行 SPECTRUM_SMOKE_EVAL 脚本）截图后退出
 */
function scheduleSmokeShot(window: MainWindow, settingsWin: SettingsWindow): void {
  const target = process.env.SPECTRUM_SMOKE_SHOT
  if (!target) return
  const delay = Number(process.env.SPECTRUM_SMOKE_MS ?? '5000')
  setTimeout(() => {
    // 冒烟截图必须先把窗口提到最前：
    // 窗口被别的程序遮挡时 Chromium 判定不可见，帧调度会把 render 置 false，
    // 渲染整段跳过，画布停留在清空后的空白状态 ——
    // 截出来的图会是全透明，让人误以为是绘制 bug。
    if (!window.win.isDestroyed()) {
      window.win.setAlwaysOnTop(true, 'screen-saver')
      window.win.showInactive()
    }
    const script = process.env.SPECTRUM_SMOKE_EVAL
    const prepared = script
      ? window.win.webContents
          .executeJavaScript(script)
          .catch((err: unknown) => console.error('[smoke] 执行脚本失败', err))
          .then(() => new Promise<void>(resolve => setTimeout(resolve, 900)))
      : Promise.resolve()
    // 追加：在设置窗口里执行脚本。
    // 之前只有频谱窗口的注入入口，导致"设置面板里点一下会发生什么"
    // 这一层只能靠手点验证；这个钩子就是为了把它变成可自动化的。
    const settingsScript = process.env.SPECTRUM_SMOKE_SETTINGS_EVAL
    const settingsPrepared = settingsScript
      ? new Promise<void>(resolve => {
          const target = settingsWin.window
          if (!target) {
            resolve()
            return
          }
          target.webContents
            .executeJavaScript(settingsScript)
            .then((result: unknown) => {
              logLine('smoke', `设置窗口脚本结果: ${String(result)}`)
            })
            .catch((err: unknown) => logLine('smoke', `设置窗口脚本失败: ${String(err)}`))
            .finally(() => setTimeout(resolve, 1200))
        })
      : Promise.resolve()
    /*
     * 导出链路的端到端验证：主进程 → 渲染进程合成 → 落盘。
     * SPECTRUM_SMOKE_EXPORT=shot 截一张；=record 录三秒再停。
     */
    const exportMode = process.env.SPECTRUM_SMOKE_EXPORT
    const exportPrepared = exportMode
      ? new Promise<void>(resolve => {
          if (exportMode === 'record') {
            window.send(IPC.exportRecordToggle)
            setTimeout(() => window.send(IPC.exportRecordToggle), 3000)
            setTimeout(resolve, 5500)
          } else {
            window.send(IPC.exportShot)
            setTimeout(resolve, 1500)
          }
        })
      : Promise.resolve()
    prepared
      .then(() => settingsPrepared)
      .then(() => exportPrepared)
      .then(() => window.win.webContents.capturePage())
      .then(image => {
        writeFileSync(target, image.toPNG())
      })
      .catch((err: unknown) => console.error('[smoke] 截图失败', err))
      .finally(() => {
        // 设置窗口单独再截一张：面板是独立窗口，主窗口的 capturePage 抓不到它。
        // 文件名把 .png 换成 .settings.png，一次冒烟能拿到两张图。
        const panel = settingsWin.window
        if (panel && !panel.isDestroyed()) {
          void panel.webContents
            .capturePage()
            .then(image => {
              writeFileSync(target.replace(/\.png$/i, '.settings.png'), image.toPNG())
            })
            .catch((err: unknown) => console.error('[smoke] 设置窗口截图失败', err))
            .finally(() => app.quit())
        } else {
          app.quit()
        }
      })
  }, delay)
}

/**
 * 启动入口。
 *
 * 单实例锁需要比"拿不到就退出"更稳一点：进程被强杀会留下僵死锁，
 * 之后每次启动都静默退出（用户看到的就是"双击没反应"）。
 * 所以拿不到锁时先探一下有没有真实例响应，没有就清掉残留进程再重试一次。
 */
async function acquireSingleInstance(): Promise<boolean> {
  if (app.requestSingleInstanceLock()) return true

  let gotSecond = false
  const onSecond = (): void => {
    gotSecond = true
  }
  app.on('second-instance', onSecond)
  const stale = await isLockStale(() => gotSecond)
  app.removeListener('second-instance', onSecond)
  if (!stale) return false

  console.warn('[main] 检测到僵死的单实例锁，清理残留进程后重试')
  const { killed, error } = killStaleInstances()
  logLine('main', `清理残留进程 killed=${killed} error=${error ?? '-'}`)
  // 即使没杀到任何进程也要重试：
  // 进程可能已经死透、只剩锁记录没释放，这种情况下 killed 是 0，
  // 但重试往往就能拿到锁。这里直接退出会让程序彻底起不来。
  await new Promise(resolve => setTimeout(resolve, 400))
  return app.requestSingleInstanceLock()
}

void acquireSingleInstance().then(acquired => {
  if (!acquired) {
    app.quit()
    return
  }
  // 自启态下第二个实例不能把窗口唤出来。
  // 开机时多个 Run 项（或用户重复勾选自启）会先后拉起同一个程序，
  // 每次都触发 second-instance，若无条件 show() 就会出现"自启后窗口照样弹出"。
  app.on('second-instance', (_event, argv) => {
    if (!shouldRevealOnSecondInstance(argv)) return
    mainWindow?.show()
  })
  // 有托盘时窗口全关不退出；托盘不可用时保持原有行为，避免进程悬空
  app.on('window-all-closed', () => {
    if (!tray) app.quit()
  })
  app.on('activate', () => mainWindow?.show())
  app
    .whenReady()
    .then(bootstrap)
    .catch((err: unknown) => {
      console.error('[main] 启动失败', err)
      app.quit()
    })
})
