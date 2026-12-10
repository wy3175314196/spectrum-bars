import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  watch,
  writeFileSync
} from 'node:fs'
import { basename, join } from 'node:path'
import { inflateSync } from 'node:zlib'

/**
 * 读取酷狗客户端下载到本机的歌词。
 *
 * 酷狗播放时会实时把歌词下到本地缓存，格式是加密的 KRC：
 *   文件头 4 字节 `krc1`，其后是「明文 zlib 压缩后按固定 16 字节密钥循环异或」的密文。
 * 解开后是逐字时间轴的 KRC 文本，这里再转成程序能直接用的标准 LRC。
 *
 * 全程只读本机文件，不联网。
 */

/** KRC 的固定异或密钥（16 字节） */
const KRC_KEY = Buffer.from([
  0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69
])

/** 酷狗缓存文件名形如「歌手 - 歌名-<32位hash>-<id>-<id>.krc」 */
const KRC_SUFFIX = /-[0-9a-fA-F]{32}-\d+-\d+\.krc$/i
/** KRC 行：「[起始毫秒,时长毫秒]正文」，正文里夹着逐字标记 <偏移,时长,-1> */
const KRC_LINE = /^\[(\d+),(\d+)\](.*)$/
const KRC_WORD = /<(\d+),(\d+),-?\d+>/g
/** 只保留 LRC 认的元信息标签 */
const KRC_META = /^\[(ti|ar|al|by|offset):(.*)\]$/i

/** 候选的酷狗歌词目录；可用环境变量 SPECTRUM_KUGOU_LYRIC 指定 */
const DEFAULT_DIRS = ['D:\\Kugou\\Lyric', 'E:\\酷狗下载\\Lyric_LRC', 'C:\\Kugou\\Lyric']

function normalize(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

/** 解密 KRC；不是合法文件时返回 null */
export function decryptKrc(raw: Buffer): string | null {
  if (raw.length < 5 || raw.subarray(0, 4).toString('latin1') !== 'krc1') return null
  const body = Buffer.from(raw.subarray(4))
  for (let i = 0; i < body.length; i++) body[i] ^= KRC_KEY[i % KRC_KEY.length]
  try {
    return inflateSync(body)
      .toString('utf8')
      .replace(/^\uFEFF/, '')
  } catch {
    return null
  }
}

/** 毫秒 → [mm:ss.xx] */
function timeTag(ms: number): string {
  const v = Math.max(0, Math.round(ms))
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `[${pad(Math.floor(v / 60000))}:${pad(Math.floor(v / 1000) % 60)}.${pad(Math.floor((v % 1000) / 10))}]`
}

/** KRC 文本 → 标准 LRC（只保留行级时间轴，逐字标记去掉） */
export function krcToLrc(text: string): string {
  const out: string[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    if (KRC_META.test(line)) {
      out.push(line)
      continue
    }
    const m = KRC_LINE.exec(line)
    if (!m) continue
    const start = Number(m[1])
    const rest = m[3]

    // 逐字标记：<偏移,时长,-1>，它管到下一个标记之前的文字
    KRC_WORD.lastIndex = 0
    const marks: Array<{ offset: number; start: number; end: number }> = []
    let wm: RegExpExecArray | null = KRC_WORD.exec(rest)
    while (wm !== null) {
      marks.push({ offset: Number(wm[1]), start: wm.index, end: wm.index + wm[0].length })
      wm = KRC_WORD.exec(rest)
    }

    if (marks.length === 0) {
      const content = rest.trim()
      if (content) out.push(`${timeTag(start)}${content}`)
      continue
    }

    // 保留逐字时间轴：写成 <mm:ss.xx>字，解析器会还原成每行的时间轴数组
    let content = ''
    for (let i = 0; i < marks.length; i++) {
      const from = marks[i].end
      const to = i + 1 < marks.length ? marks[i + 1].start : rest.length
      const word = rest.slice(from, to)
      if (!word) continue
      content += `<${timeTag(start + marks[i].offset).slice(1, -1)}>${word}`
    }
    if (content.trim()) out.push(`${timeTag(start)}${content}`)
  }
  return out.join('\n')
}

/** 目录内容缓存：酷狗会不断往里写新歌词，按 mtime 失效 */
const listingCache = new Map<string, { mtime: number; names: string[] }>()

function listNames(dir: string): string[] {
  try {
    const mtime = statSync(dir).mtimeMs
    const hit = listingCache.get(dir)
    if (hit && hit.mtime === mtime) return hit.names
    const names = readdirSync(dir)
    listingCache.set(dir, { mtime, names })
    return names
  } catch {
    return []
  }
}

/**
 * 现有的酷狗歌词目录（按优先级）。
 *
 * 设了环境变量 SPECTRUM_KUGOU_LYRIC 就**只**用它 —— 既方便换目录，也让测试能完全隔离。
 */
export function kugouLyricDirs(): string[] {
  const override = process.env.SPECTRUM_KUGOU_LYRIC
  const candidates = override ? [override] : DEFAULT_DIRS
  return candidates.filter(dir => existsSync(dir))
}

/** 文件名 → 「歌手 - 歌名」；解析不出来时返回 null */
export function baseNameOf(fileName: string): string | null {
  if (KRC_SUFFIX.test(fileName)) return fileName.replace(KRC_SUFFIX, '')
  if (/\.lrc$/i.test(fileName)) return fileName.replace(/\.lrc$/i, '')
  return null
}

/**
 * 在酷狗缓存里找这首歌的歌词文件。
 *
 * 依次接受：歌手与歌名都对得上 → 文件名就叫歌名 → 任意歌手 + 这首歌名 → 包含匹配。
 * 最后一级只给长歌名用，避免「雨」匹配到「夜雨时」。
 */
export function findKugouLyricFile(dirs: string[], title: string, artist: string): string | null {
  const wantFull = normalize(artist ? `${artist} - ${title}` : title)
  const wantTitle = normalize(title)
  const titleTail = `-${wantTitle}`
  let anyArtist: string | null = null
  let contains: string | null = null
  for (const dir of dirs) {
    for (const name of listNames(dir)) {
      const base = baseNameOf(name)
      if (!base) continue
      const normalized = normalize(base)
      if (normalized === wantFull || normalized === wantTitle) return join(dir, name)
      if (!anyArtist && normalized.endsWith(titleTail)) anyArtist = join(dir, name)
      if (!contains && wantTitle.length >= 4 && normalized.includes(wantTitle)) contains = join(dir, name)
    }
  }
  return anyArtist ?? contains
}

/**
 * 读出这首歌的 LRC 文本；没有或解不开时返回 null。
 *
 * 目录里既可能有原始 KRC，也可能有已经转好的 LRC，两种都认。
 */
export function readKugouLyric(title: string, artist: string): string | null {
  const dirs = kugouLyricDirs()
  if (dirs.length === 0) return null
  const file = findKugouLyricFile(dirs, title, artist)
  if (!file) return null
  return readAsLrc(file)
}

/** 把一个酷狗缓存文件读成 LRC 文本（KRC 解密 + 转换，LRC 原样） */
function readAsLrc(file: string): string | null {
  try {
    if (/\.lrc$/i.test(file)) {
      const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
      return /\[\d{1,3}:\d{1,2}/.test(text) ? text : null
    }
    const plain = decryptKrc(readFileSync(file))
    if (!plain) return null
    const lrc = krcToLrc(plain)
    return lrc.length > 0 ? lrc : null
  } catch {
    return null
  }
}

/** 「歌手 - 歌名」→ 两段；没有歌手时 artist 为空 */
function parseBase(base: string): { artist: string; title: string } {
  const idx = base.indexOf(' - ')
  if (idx <= 0) return { artist: '', title: base.trim() }
  return { artist: base.slice(0, idx).trim(), title: base.slice(idx + 3).trim() }
}

/** 归一化：去空白与常见分隔符，转小写 */
function squash(value: string): string {
  return value.toLowerCase().replace(/[\s()（）_、,&/·・.-]/g, '')
}

/** 歌手字符串拆成几个候选 token（按常见分隔符） */
function artistTokens(artist: string): string[] {
  return artist
    .split(/[、,_&/·・()（）]|\s{2,}|\s+(?:feat\.?|ft\.?)\s+/i)
    .map(squash)
    .filter(token => token.length >= 2)
}

/**
 * 两个文件名是不是同一首歌。
 *
 * 歌名必须一致；歌手只要「有一个 token 互相包含」就算同一首 ——
 * 酷狗缓存用「小时姑娘、音药配方」，别的来源可能只写「小时姑娘」，
 * 直接按名字比对就会把同一首歌存成两个文件。
 * 歌手对不上（周杰伦 vs 别人）时仍然视为不同的歌，避免把两版歌词互相覆盖。
 */
export function sameSong(
  a: { artist: string; title: string },
  b: { artist: string; title: string }
): boolean {
  if (squash(a.title) !== squash(b.title)) return false
  // 有一边没写歌手：无从区分，按同一首处理
  if (!a.artist || !b.artist) return true
  const ta = artistTokens(a.artist)
  const tb = artistTokens(b.artist)
  if (ta.length === 0 || tb.length === 0) {
    // 歌手名太短（如「1」）拆不出 token：退回整串包含
    const sa = squash(a.artist)
    const sb = squash(b.artist)
    return sa.includes(sb) || sb.includes(sa)
  }
  for (const x of ta) {
    for (const y of tb) {
      if (x.includes(y) || y.includes(x)) return true
    }
  }
  return false
}

/**
 * 在歌词目录里找同一首歌已经存在的文件（名字可能不同）。
 *
 * 导出给在线获取那条路用：本地已经有同一首歌（只是歌手写法不同）时不要再下一份。
 */
export function findExistingLyricFile(targetDir: string, base: string): string | null {
  const want = parseBase(base)
  let fallback: string | null = null
  for (const name of listNames(targetDir)) {
    if (!/\.lrc$/i.test(name)) continue
    const other = parseBase(name.slice(0, -4))
    if (!sameSong(want, other)) continue
    if (name.slice(0, -4) === base) return join(targetDir, name)
    fallback ??= join(targetDir, name)
  }
  return fallback
}

function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, '_').trim()
}

/** 导入结果 */
type ImportResult = 'imported' | 'skipped' | 'failed'

/**
 * 导入一个文件到歌词目录。
 *
 * overwrite 为真且内容不同时会覆盖 —— 酷狗的歌词才是「和客户端看到的一致」的那份，
 * 之前被在线接口写进去的同名文件可能是另一首歌。覆盖前先把旧文件备份到 lyrics/backup/，
 * 备份已存在就不再覆盖（保留最早的那份）。
 */
function importOne(file: string, base: string, targetDir: string, overwrite = false): ImportResult {
  const lrc = readAsLrc(file)
  if (!lrc) return 'failed'
  // 同一首歌可能已经有别的名字的文件（歌手写法不同）：写进那一份，不再造新文件
  const target = findExistingLyricFile(targetDir, base) ?? join(targetDir, `${safeFileName(base)}.lrc`)
  if (existsSync(target)) {
    if (!overwrite) return 'skipped'
    let current = ''
    try {
      current = readFileSync(target, 'utf8')
    } catch {
      return 'failed'
    }
    if (current === lrc) return 'skipped'
    backup(target, targetDir)
  }
  writeFileSync(target, lrc, 'utf8')
  return 'imported'
}

/** 覆盖前备份旧歌词；备份目录不会被扫描，不影响匹配 */
function backup(target: string, targetDir: string): void {
  try {
    const dir = join(targetDir, 'backup')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, target.slice(targetDir.length + 1))
    if (existsSync(file)) return
    copyFileSync(target, file)
  } catch {
    // 备份失败不阻塞导入：宁可丢掉旧文件，也不要让同步整体停摆
  }
}

/**
 * 把当前这首歌的酷狗歌词同步进歌词目录。
 *
 * 与全量导入不同：内容不同会**覆盖**（旧文件先备份）。返回是否真的写了文件。
 */
export function syncKugouSong(title: string, artist: string, targetDir: string): boolean {
  const dirs = kugouLyricDirs()
  if (dirs.length === 0) return false
  const file = findKugouLyricFile(dirs, title, artist)
  if (!file) return false
  const base = baseNameOf(basename(file))
  if (!base) return false
  return importOne(file, base, targetDir, true) === 'imported'
}

export interface DedupeStats {
  /** 有重复的歌名组数 */
  groups: number
  /** 被挪进 backup 的文件数 */
  moved: number
}

/**
 * 清理重复：同一首歌有多个文件时保留一份，其余挪到 `lyrics/backup/`。
 *
 * 保留规则依次是：带逐字时间轴的优先 → 歌手写得更全的优先 → 修改时间新的优先。
 * 挪走而不是删除：万一把两首不同的歌判成了同一首，还能在 backup 里找回来。
 */
export function dedupeLyrics(targetDir: string): DedupeStats {
  const files = listNames(targetDir).filter(name => /\.lrc$/i.test(name))
  const groups: Array<Array<{ name: string; artist: string; title: string }>> = []
  for (const name of files) {
    const parsed = parseBase(name.slice(0, -4))
    const group = groups.find(candidates => sameSong(candidates[0], parsed))
    if (group) group.push({ name, ...parsed })
    else groups.push([{ name, ...parsed }])
  }

  const stats: DedupeStats = { groups: 0, moved: 0 }
  const backupDir = join(targetDir, 'backup')
  for (const group of groups) {
    if (group.length < 2) continue
    stats.groups++
    const scored = group.map(entry => {
      const file = join(targetDir, entry.name)
      let hasWords = false
      let mtime = 0
      try {
        hasWords = /<\d{1,3}:\d{2}/.test(readFileSync(file, 'utf8'))
        mtime = statSync(file).mtimeMs
      } catch {
        // 读不到就按最差处理
      }
      return { ...entry, file, hasWords, mtime }
    })
    scored.sort((a, b) => {
      if (a.hasWords !== b.hasWords) return a.hasWords ? -1 : 1
      if (a.artist.length !== b.artist.length) return b.artist.length - a.artist.length
      return b.mtime - a.mtime
    })
    for (const loser of scored.slice(1)) {
      try {
        mkdirSync(backupDir, { recursive: true })
        let target = join(backupDir, loser.name)
        // 备份里已有同名文件就换个名字，绝不覆盖
        for (let i = 1; existsSync(target); i++) target = join(backupDir, `${loser.name}.${i}`)
        renameSync(loser.file, target)
        stats.moved++
      } catch {
        // 挪不动就留着，下次再清
      }
    }
  }
  return stats
}

export interface ImportStats {
  imported: number
  skipped: number
  failed: number
}

/**
 * 把酷狗缓存里的歌词全部导入程序歌词目录。
 *
 * 分批让出主线程：主进程同时在转发 PCM，一次解密上千个文件不能把事件循环占死。
 */
export async function importKugouLyrics(
  targetDir: string,
  options: { onProgress?: (done: number, total: number) => void; overwrite?: boolean } = {}
): Promise<ImportStats> {
  const { onProgress, overwrite = false } = options
  const dirs = kugouLyricDirs()
  // 名字与路径分开存：baseNameOf 只认文件名，拿到完整路径会把目录也当成歌名
  const files: Array<{ file: string; base: string }> = []
  for (const dir of dirs) {
    for (const name of listNames(dir)) {
      const base = baseNameOf(name)
      if (base) files.push({ file: join(dir, name), base })
    }
  }

  const stats: ImportStats = { imported: 0, skipped: 0, failed: 0 }
  const BATCH = 25
  // 同名只处理一次：目录是有优先级的（原始 KRC 在前、已转好的 LRC 在后），
  // 否则后面那份纯 LRC 会把前面带逐字时间轴的版本盖掉
  const done = new Set<string>()
  for (let i = 0; i < files.length; i++) {
    const { file, base } = files[i]
    const name = `${safeFileName(base)}.lrc`
    if (done.has(name)) {
      stats.skipped++
      continue
    }
    done.add(name)
    // 全量导入默认不覆盖：只补缺的，避免每次启动都重写一遍
    const result = importOne(file, base, targetDir, overwrite)
    if (result === 'imported') stats.imported++
    else if (result === 'skipped') stats.skipped++
    else stats.failed++
    if ((i + 1) % BATCH === 0) {
      onProgress?.(i + 1, files.length)
      await new Promise<void>(resolve => setImmediate(resolve))
    }
  }
  onProgress?.(files.length, files.length)
  return stats
}

/**
 * 盯住酷狗缓存目录：有新歌词就立刻解密导入。
 *
 * 酷狗是播放后才下载歌词的，比换歌晚几秒；只靠"换歌时查一次"会错过，
 * 所以这里常驻监听。返回停止函数。
 */
export function watchKugouLyrics(targetDir: string, onImported: (file: string) => void): () => void {
  const stops: Array<() => void> = []
  for (const dir of kugouLyricDirs()) {
    let timer: ReturnType<typeof setTimeout> | null = null
    const pending = new Map<string, string>()
    try {
      const watcher = watch(dir, (_event, name) => {
        if (!name) return
        const base = baseNameOf(name)
        if (!base) return
        pending.set(join(dir, name), base)
        // 写入是分几次完成的，攒一下再处理
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          for (const [file, base] of pending) {
            if (importOne(file, base, targetDir, true) === 'imported') onImported(file)
          }
          pending.clear()
          timer = null
        }, 600)
      })
      stops.push(() => {
        if (timer) clearTimeout(timer)
        watcher.close()
      })
    } catch {
      // 目录不可监听（权限、被删）就算了：换歌时的即时查找仍然有效
    }
  }
  return () => {
    for (const stop of stops) stop()
  }
}
