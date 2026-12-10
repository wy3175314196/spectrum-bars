import { execFile } from 'node:child_process'
import type { Dirent } from 'node:fs'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { LyricDoc } from '../../shared/lyrics/lrc'
import { parseLrc } from '../../shared/lyrics/lrc'
import { MediaProbe } from './MediaProbe'

/**
 * 当前播放的媒体信息与歌词。
 *
 * 播放进度只有一个可靠来源：Windows SMTC（系统媒体传输控件）。
 * loopback 采集只拿得到音频流，没有任何"播到第几秒"的信息，
 * 所以歌词同步必须走 SMTC 的时间轴。
 *
 * 读取方式：定时执行一段 PowerShell 调用 WinRT API。不引入原生依赖，
 * 1 秒一次的精度对歌词足够（LRC 的常见粒度就是 0.1 秒）。
 */
export interface MediaState {
  /** 是否检测到正在播放的媒体 */
  active: boolean
  title: string
  artist: string
  /** 播放位置，毫秒 */
  positionMs: number
  /** 总时长，毫秒 */
  durationMs: number
  /** SMTC 会话的来源应用（AppUserModelId），用于判断到底是谁在报 */
  source: string
  /** 播放状态：playing / paused / stopped */
  status: string
  /**
   * SMTC 子系统状态。
   *
   * 'ok' 正常；'unavailable' 管理器创建失败（服务挂死或不可用）。
   * 两者对用户意味着完全不同的事：一个是「没在放歌」，
   * 另一个是「系统媒体服务出问题了」，不能都显示成"未检测到"。
   */
  smtc: 'ok' | 'unavailable'
}

const EMPTY: MediaState = {
  active: false,
  title: '',
  artist: '',
  positionMs: 0,
  durationMs: 0,
  status: 'stopped',
  source: '',
  smtc: 'ok'
}

/** PowerShell 探测脚本：输出一行 JSON，字段名与 MediaState 对齐 */
const PROBE = `
$ErrorActionPreference = 'Stop'
# PowerShell 5.1 默认按系统 ANSI 输出，中文歌名会变成问号导致歌词匹配失败，
# 必须强制成 UTF-8 再写 stdout。
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
  })[0]
  function Await($op, $type) {
    $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait(2000)) { return $null }
    if ($task.IsFaulted -or -not $task.IsCompleted) { return $null }
    return $task.Result
  }
  $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  if (-not $mgr) { Write-Output '{"active":false}'; exit 0 }
  $s = $mgr.GetCurrentSession()
  if (-not $s) { Write-Output '{"active":false}'; exit 0 }
  $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $tl = $s.GetTimelineProperties()
  $info = $s.GetPlaybackInfo()
  $obj = [ordered]@{
    active = $true
    title = if ($p) { $p.Title } else { '' }
    artist = if ($p) { $p.Artist } else { '' }
    positionMs = [math]::Round($tl.Position.TotalMilliseconds)
    durationMs = [math]::Round($tl.EndTime.TotalMilliseconds)
    status = [string]$info.PlaybackStatus
  }
  Write-Output ($obj | ConvertTo-Json -Compress)
} catch {
  Write-Output '{"active":false}'
}
`

/** 歌词目录：用户把 .lrc 放这里，按歌名匹配 */
/**
 * 歌词目录。
 *
 * 优先放在**程序自己的文件夹**下（便携版是 exe 同级，开发态是仓库根目录），
 * 这样用户能直接看到、直接往里丢 .lrc，不用去 %APPDATA% 里翻。
 *
 * 但程序可能装在受保护的位置（Program Files），那里不可写，
 * 所以创建失败时回退到 userData —— 宁可路径深一点，也不能因为写不进去而没有歌词。
 */
export function lyricsDir(): string {
  // 不能用 process.cwd()：从快捷方式或别的目录启动时它指向那儿，
  // 于是"程序旁边的 lyrics"就找不到了，静默回退到只有部分文件的旧目录，
  // 表现就是"重启之后歌词没了"。
  // app.getAppPath() 在开发态稳定返回工程根目录，不受启动目录影响。
  const base = app.isPackaged ? dirname(app.getPath('exe')) : app.getAppPath()
  const preferred = join(base, 'lyrics')
  if (ensureDir(preferred)) return preferred
  const fallback = join(app.getPath('userData'), 'lyrics')
  ensureDir(fallback)
  return fallback
}

/**
 * 需要扫描的歌词目录。
 *
 * pending 子目录放「只有歌名、还没补时间轴」的占位歌词。
 * 单独放一层，既能让正式歌词一眼可数，又不至于让那些歌完全没有显示。
 */
export function searchableLyricDirs(): string[] {
  const base = lyricsDir()
  const out = [base]
  const pending = join(base, 'pending')
  if (existsSync(pending)) out.push(pending)
  return out
}

function ensureDir(dir: string): boolean {
  if (existsSync(dir)) return true
  try {
    mkdirSync(dir, { recursive: true })
    return true
  } catch {
    return false
  }
}

/**
 * 把旧位置（userData/lyrics）里的歌词搬到新的程序目录。
 *
 * 只**复制**不删除：万一用户还想从旧位置取用，原件仍在。
 * 目标是空的才搬，避免把用户在新目录里已经整理好的文件覆盖掉。
 */
export function migrateLegacyLyrics(): { copied: number } {
  const target = lyricsDir()
  const legacy = join(app.getPath('userData'), 'lyrics')
  if (target === legacy) return { copied: 0 }
  try {
    const existing = readdirSync(target).filter(n => /\.lrc$/i.test(n))
    if (existing.length > 0) return { copied: 0 }
    const olds = readdirSync(legacy).filter(n => /\.lrc$/i.test(n))
    let copied = 0
    for (const name of olds) {
      try {
        copyFileSync(join(legacy, name), join(target, name))
        copied++
      } catch {
        // 单个文件失败不影响其它
      }
    }
    return { copied }
  } catch {
    return { copied: 0 }
  }
}

/** 把歌名/歌手里不能做文件名的字符替换掉 */
function safeName(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, '_').trim()
}

/**
 * 按歌名查找 LRC。匹配顺序：
 *   1. 「歌手 - 歌名.lrc」
 *   2. 「歌名.lrc」
 *   3. 目录里任意包含歌名的 .lrc（宽松兜底）
 */
/**
 * 歌词索引：把用户音乐目录里的 .lrc 全部登记下来。
 *
 * 为什么不每次现搜：一首歌切换要匹配一次，递归遍历整个音乐库可能要几百毫秒，
 * 会卡住轮询。改成启动/改配置时扫一遍，之后只查内存表。
 */
let index: Map<string, string> | null = null

/** 把文件名规范化成查找键：去掉 .lrc、去空格、统一小写 */
function indexKey(name: string): string {
  return name
    .replace(/\.lrc$/i, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

/**
 * 扫描目录（含子目录）建立歌词索引。
 * @param dirs 用户配置的音乐目录
 */
export function rebuildLyricIndex(dirs: string[]): void {
  index = new Map()
  const walk = (dir: string, depth: number): void => {
    if (depth > 4) return
    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full, depth + 1)
      } else if (/\.lrc$/i.test(entry.name)) {
        const key = indexKey(entry.name)
        // 先到先得：同一首歌有多个版本时保留外层目录的那个
        if (index && !index.has(key)) index.set(key, full)
      }
    }
  }
  for (const dir of dirs) walk(dir, 0)
}

/** 在索引里找匹配项 */
function lookupIndex(title: string, artist: string): string | null {
  if (!index || index.size === 0) return null
  const keys = [
    indexKey(`${artist} - ${title}`),
    indexKey(title),
    // 反过来的写法：歌名 - 歌手
    indexKey(`${title} - ${artist}`)
  ]
  for (const key of keys) {
    const hit = index.get(key)
    if (hit) return hit
  }
  // 宽松兜底：文件名包含歌名即可（要求歌名够长，避免误匹配）
  if (title.length >= 4) {
    const needle = indexKey(title)
    for (const [key, path] of index) {
      if (key.includes(needle)) return path
    }
  }
  return null
}

/**
 * 查找歌词文件，按优先级：
 *   1. 用户手动指定的文件
 *   2. lyrics 目录里的「歌手 - 歌名.lrc」/「歌名.lrc」
 *   3. lyrics 目录里的模糊匹配（文件名包含歌名）
 *   4. 音乐目录索引（含子目录）
 *
 * 第 3 条是关键：播放器通过 SMTC 给出的 title 经常不带歌手
 * （例如播放「MIKS - Left Alone - Slowed.mp3」只报「Left Alone - Slowed」），
 * 而 LRC 文件名是「歌手 - 歌名」，精确匹配必然落空。
 */
/**
 * 给一个歌词文件名打分。**唯一的评分实现**。
 *
 * 自动匹配（findLyricFile）和候选列表（listLyricCandidates）都调它，
 * 保证「面板里排第一的」就是「实际会用的」，不会出现两套规则打架。
 *
 * 分档理由：
 *   - 长标题（≥4 字）用"包含"就够了，「太聪明」不会撞上无关文件
 *   - 短标题（1–3 字）必须更严：「雨」不能匹配「夜雨时」，
 *     所以只认「歌名」本身，或「歌手 - 歌名」「歌名 - 歌手」这两种整体形态。
 *     两种写法都要覆盖，因为本地命名并不统一
 *     （既有「乡野低频 - 莫忙.lrc」也有「雨 - 某歌手.lrc」）
 *
 * @returns 0 表示不匹配；分数越高越可信
 */
export function scoreLyricName(fileName: string, title: string, artist: string): number {
  if (!/\.lrc$/i.test(fileName)) return 0
  const needle = indexKey(title)
  if (!needle) return 0
  const key = indexKey(fileName.replace(/\.lrc$/i, ''))
  if (!key) return 0
  const artistKey = indexKey(artist)

  // 注意：indexKey 会把空白全部删掉，所以归一化后分隔符是「-」而不是「 - 」。
  // 早先这里按带空格的形式比较，导致「歌手 - 歌名」这类最典型的命名全都不匹配。
  const artistPrefix = artistKey ? `${artistKey}-${needle}` : ''

  if (artistPrefix && key === artistPrefix) return 1000
  if (key === needle) return 900
  if (key.startsWith(`${needle}-`)) return 800

  if (needle.length >= 4) {
    if (!key.includes(needle)) return 0
    // 越接近越可信：优先「XX-歌名」而不是「XX-歌名-某个版本」
    return Math.max(600 - (key.length - needle.length), 520)
  }

  // 短标题：严格，但仍要放行「歌名 + 括号后缀」这种常见写法。
  // 例如「乡野低频-莫忙(live版)」显然是同一首歌，
  // 只认结尾会把这类文件全部漏掉。
  if (key.endsWith(`-${needle}`)) return 500
  if (key.includes(`-${needle}(`) || key.includes(`-${needle}（`)) return 480
  return 0
}

/**
 * 歌曲的稳定标识：归一化后的「歌名 + 歌手」。
 * 用作 overrides 的键，保证同一首歌在标题大小写/空格有细微差异时仍能命中。
 */
export function songKey(title: string, artist: string): string {
  return `${indexKey(title)}\u0000${indexKey(artist)}`
}

export interface LyricCandidate {
  /** 绝对路径 */
  path: string
  /** 文件名，给用户看 */
  name: string
  /** 匹配得分，越高越可信 */
  score: number
}

/**
 * 列出候选歌词文件，供用户手动指定。
 *
 * 自动匹配不可能百分百准确（同名的 Live/翻唱/Remix 版本、播放器把歌名
 * 拼上后缀等），所以要把"机器认为最像的若干个"摊开给人挑。
 *
 * 打分规则（从高到低）：
 *   1000  「歌手 - 歌名」完全对应
 *    900  「歌名」本身
 *    800  「歌名 - 歌手」
 *    600  长标题包含匹配，按长度差递减
 *    500  短标题的整体形态匹配
 */
/**
 * 目录里的 .lrc 文件名缓存，按目录 mtime 失效。
 *
 * 歌词候选面板每 2 秒问一次，一次查询里同一个目录会被读三遍
 * （findLyricFile、loadLyrics、listLyricCandidates 各一遍）。
 * 大歌词库下每次都是几十毫秒的同步遍历，而主线程同时在转发 PCM。
 */
const lrcListingCache = new Map<string, { mtime: number; names: string[] }>()

function listLrcNames(dir: string): string[] {
  try {
    const mtime = statSync(dir).mtimeMs
    const hit = lrcListingCache.get(dir)
    // 目录 mtime 在增删改文件名时变化；只改文件内容不影响这里（我们也只看名字）
    if (hit && hit.mtime === mtime) return hit.names
    const names = readdirSync(dir).filter(raw => /\.lrc$/i.test(raw))
    lrcListingCache.set(dir, { mtime, names })
    return names
  } catch {
    return []
  }
}

export function listLyricCandidates(
  title: string,
  artist: string,
  extraDirs: string[] = []
): LyricCandidate[] {
  if (!indexKey(title)) return []

  const dirs = [...searchableLyricDirs(), ...extraDirs]
  const seen = new Set<string>()
  const out: LyricCandidate[] = []

  for (const dir of dirs) {
    for (const raw of listLrcNames(dir)) {
      const full = join(dir, raw)
      if (seen.has(full)) continue
      seen.add(full)
      // 与自动匹配共用同一套评分，避免两处规则漂移
      const score = scoreLyricName(raw, title, artist)
      if (score <= 0) continue
      out.push({ path: full, name: raw, score })
    }
  }

  out.sort((a, b) => b.score - a.score || a.name.length - b.name.length)
  return out
}

export function findLyricFile(
  title: string,
  artist: string,
  searchDirs: string[] = [],
  overrides: Record<string, string> = {}
): string | null {
  /*
   * 优先级只有三层，且都不跨歌：
   *
   *   1. 这首歌手动指定过 → 用它
   *   2. 歌词目录里有「歌手 - 歌名.lrc」或「歌名.lrc」→ 用它
   *   3. 评分最高的候选
   *
   * 这里刻意**没有**全局 manualFile 这一层。它是早期为了
   * 「播放器不报歌名」而加的，但一旦设置就会对所有歌生效，
   * 表现为换歌后仍显示上一首的歌词，是匹配逻辑混乱的主要来源。
   * 需要手动的场景已经由 overrides（按键按歌）覆盖。
   */
  if (!title) return null
  const pinned = overrides[songKey(title, artist)]
  if (pinned && existsSync(pinned)) return pinned
  const dir = lyricsDir()

  const exact = [
    join(dir, `${safeName(artist)} - ${safeName(title)}.lrc`),
    join(dir, `${safeName(title)}.lrc`)
  ]
  for (const candidate of exact) {
    if (existsSync(candidate)) return candidate
  }

  // 走与"候选列表"完全相同的评分逻辑，保证两处结论一致：
  // 面板里排第一的那个，就是实际会用的那个。
  // 之前这里是另一套手写规则，出现过"候选第一名和实际匹配不一致"的困惑。
  const candidates = listLyricCandidates(title, artist, searchDirs)
  if (candidates.length > 0) return candidates[0].path

  if (index === null && searchDirs.length > 0) rebuildLyricIndex(searchDirs)
  return lookupIndex(title, artist)
}

/** 读取并解析歌词；文件不存在或解析失败返回 null */
export function loadLyrics(
  title: string,
  artist: string,
  searchDirs: string[] = [],
  overrides: Record<string, string> = {}
): { doc: LyricDoc; file: string } | null {
  return loadLyricsFromFile(findLyricFile(title, artist, searchDirs, overrides))
}

/** 已经知道用哪个文件时直接解析，省掉一次查找（查找要遍历歌词目录） */
export function loadLyricsFromFile(file: string | null): { doc: LyricDoc; file: string } | null {
  if (!file) return null
  try {
    const doc = parseLrc(readFileSync(file, 'utf8'))
    if (doc.lines.length === 0) return null
    return { doc, file }
  } catch {
    return null
  }
}

/**
 * SMTC 轮询器。只在需要时才起进程，空闲时不占资源。
 */
export class MediaWatcher {
  private timer: ReturnType<typeof setInterval> | null = null
  /** 兜底轮询间隔（毫秒），常驻探针放弃后才用得上 */
  private intervalMs = 1000
  private busy = false
  private last: MediaState = EMPTY
  private listening = false
  /** 常驻探测进程；为 null 表示走"每次起进程"的兜底路径 */
  private probe: MediaProbe | null = null
  /** 当前生效的歌词查找配置 */
  private lyricsConfig: {
    searchDirs: string[]
    overrides: Record<string, string>
  } = { searchDirs: [], overrides: {} }

  /**
   * 更新歌词查找配置。
   * 配置变化时重建索引并清空缓存，让下一轮轮询立刻重新匹配。
   */
  configureLyrics(searchDirs: string[], overrides: Record<string, string> = {}): void {
    // overrides 变化也要触发重新匹配：用户刚点选的指定必须立刻生效
    const overridesChanged = JSON.stringify(overrides) !== JSON.stringify(this.lyricsConfig.overrides)
    const changed =
      searchDirs.length !== this.lyricsConfig.searchDirs.length ||
      searchDirs.some((d, i) => d !== this.lyricsConfig.searchDirs[i]) ||
      overridesChanged
    this.lyricsConfig = { searchDirs, overrides }
    if (!changed) return
    rebuildLyricIndex(searchDirs)
    // 清缓存：下一次轮询会按新配置重新匹配，而不是沿用旧结果
    this.lastLyrics = null
  }

  /** 强制重新匹配一次歌词（用户点了「重新匹配」） */
  reloadLyrics(): void {
    rebuildLyricIndex(this.lyricsConfig.searchDirs)
    this.lastLyrics = null
  }

  constructor(
    private readonly onState: (state: MediaState, lyrics: { doc: LyricDoc; file: string } | null) => void
  ) {}

  start(intervalMs = 1000): void {
    if (this.listening) return
    this.listening = true
    this.intervalMs = intervalMs
    // 优先常驻进程：每 250ms 探测一次，换歌几乎立刻反映出来。
    // 它反复启动失败时 onGiveUp 会把 probe 置空，并起兜底定时器。
    this.probe = new MediaProbe({
      onLine: line => {
        if (this.listening) this.consumeLine(line)
      },
      onGiveUp: reason => {
        console.warn(`[media] 常驻探测放弃：${reason}，回退到逐次探测`)
        this.probe?.stop()
        this.probe = null
        this.startFallback()
      }
    })
    this.probe.start()
  }

  /**
   * 兜底定时器：只在常驻探针不可用时才起。
   *
   * 探针活着时 poll() 会直接返回，定时器纯属空转；
   * 而探针一旦放弃就不再有回调，必须有人接手。
   */
  private startFallback(): void {
    if (!this.listening || this.timer !== null) return
    this.timer = setInterval(() => void this.poll(), this.intervalMs)
  }

  stop(): void {
    this.listening = false
    this.probe?.stop()
    this.probe = null
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  get state(): MediaState {
    return this.last
  }

  private poll(): void {
    // 常驻探针可用时走它（每 400ms 一行，换歌响应快得多）；
    // 探针反复启动失败则回退到"每次起进程"的老路径。
    if (this.probe) return
    // 上一次还没回来就跳过，避免进程堆积
    if (this.busy) return
    this.busy = true
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PROBE],
      { timeout: 4000, windowsHide: true },
      (err, stdout) => {
        this.busy = false
        if (!this.listening) return
        const line = !err && stdout ? (stdout.trim().split(/\r?\n/).pop() ?? '') : ''
        this.consumeLine(line)
      }
    )
  }

  /** 解析一行探测输出并推进状态；两条路径（常驻/单次）共用 */
  private consumeLine(line: string): void {
    let next = EMPTY
    if (line) {
      try {
        const parsed = JSON.parse(line) as Partial<MediaState>
        next = {
          active: parsed.active === true,
          title: typeof parsed.title === 'string' ? parsed.title : '',
          artist: typeof parsed.artist === 'string' ? parsed.artist : '',
          positionMs: Number(parsed.positionMs) || 0,
          durationMs: Number(parsed.durationMs) || 0,
          status: typeof parsed.status === 'string' ? parsed.status : 'stopped',
          source: typeof parsed.source === 'string' ? parsed.source : '',
          smtc: parsed.smtc === 'unavailable' ? 'unavailable' : 'ok'
        }
      } catch {
        next = EMPTY
      }
    }

    // 只有换歌时才重新读歌词文件，避免每帧读盘
    let lyrics: { doc: LyricDoc; file: string } | null = null
    const changed =
      next.active &&
      (next.title !== this.last.title || next.artist !== this.last.artist || next.active !== this.last.active)
    if (next.active) {
      lyrics =
        changed || this.lastLyrics === null
          ? loadLyrics(next.title, next.artist, this.lyricsConfig.searchDirs, this.lyricsConfig.overrides)
          : this.lastLyrics
    }
    // 每次匹配到就缓存，避免重复读盘；lastLyrics 被 configureLyrics/reloadLyrics 置空后会重新读
    if (changed) this.lastLyrics = lyrics ?? null
    if (!next.active) this.lastLyrics = null

    this.last = next
    this.onState(next, lyrics)
  }

  private lastLyrics: { doc: LyricDoc; file: string } | null = null
}
