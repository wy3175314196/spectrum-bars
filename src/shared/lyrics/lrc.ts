/**
 * LRC 歌词解析：把带时间戳的歌词文本转成可按时间查找的行数组。
 *
 * 支持的常见写法：
 *   [00:12.34]歌词
 *   [00:12]歌词
 *   [00:12.345]歌词
 *   [ar:歌手] [ti:标题] [offset:+500] 等元信息标签
 * 一行里多个时间戳（[00:10.00][00:20.00]副歌）会展开成多条。
 */
export interface LyricWord {
  /** 这个字（或词）开始的绝对时间，毫秒 */
  time: number
  text: string
}

export interface LyricLine {
  /** 起始时间，毫秒 */
  time: number
  /** 歌词文本；空串表示间奏 */
  text: string
  /**
   * 逐字时间轴；只有带 `<mm:ss.xx>` 标记的歌词才有（酷狗 KRC 转出来的）。
   * 没有时渲染层按整行时长均分。
   */
  words?: LyricWord[]
}

export interface LyricMeta {
  title?: string
  artist?: string
  /** 整体偏移（毫秒），正值表示歌词提前 */
  offset: number
}

export interface LyricDoc {
  lines: LyricLine[]
  meta: LyricMeta
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
/** 逐字标记：<mm:ss.xx>，酷狗 KRC 转成 LRC 时带的就是这个 */
const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g
const META_TAG = /^\[(ti|ar|al|by|offset):(.*)\]$/

/** 把 mm:ss.xx 转成毫秒；小数部分按位数解释（.5 = 500ms，.50 = 500ms） */
function toMs(min: string, sec: string, frac?: string): number {
  const m = Number(min)
  const s = Number(sec)
  let ms = 0
  if (frac) {
    // 两位是百分秒、三位是毫秒，一位按十分之一秒
    ms = frac.length === 1 ? Number(frac) * 100 : frac.length === 2 ? Number(frac) * 10 : Number(frac)
  }
  return m * 60000 + s * 1000 + ms
}

/**
 * 解析 LRC 文本。无法识别的行会被忽略，保证脏数据不会让整个歌词失效。
 */
/**
 * 中文 LRC 常见把制作信息写在正文里（而不是 [ti:] 标签），
 * 例如「[00:00.00]作词: 某某」。这些行不该当歌词滚动。
 */
const CREDIT_PATTERN =
  /^\s*(作词|作曲|编曲|制作人?|出品|发行|混音|母带|监制|录音|和声|吉他|贝斯|鼓|键盘|弦乐|词|曲|OP|SP|演唱|原唱)\s*[:：]/i

export function parseLrc(source: string): LyricDoc {
  const lines: LyricLine[] = []
  const meta: LyricMeta = { offset: 0 }
  if (!source) return { lines, meta }

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue

    const metaMatch = META_TAG.exec(line)
    if (metaMatch) {
      const key = metaMatch[1]
      const value = metaMatch[2].trim()
      if (key === 'ti') meta.title = value
      else if (key === 'ar') meta.artist = value
      else if (key === 'offset') {
        const n = Number(value)
        if (Number.isFinite(n)) meta.offset = n
      }
      continue
    }

    // 收集本行所有时间标签，剩下的部分是歌词文本
    TIME_TAG.lastIndex = 0
    const times: number[] = []
    let match: RegExpExecArray | null = TIME_TAG.exec(line)
    while (match !== null) {
      const ms = toMs(match[1], match[2], match[3])
      if (Number.isFinite(ms)) times.push(ms)
      match = TIME_TAG.exec(line)
    }
    if (times.length === 0) continue

    const words = parseWords(line)
    const text = line.replace(TIME_TAG, '').replace(WORD_TAG, '').trim()
    // 制作信息不当歌词：中文 LRC 常把它们写成带时间戳的正文行
    if (CREDIT_PATTERN.test(text)) continue
    for (const time of times) lines.push(words ? { time, text, words } : { time, text })
  }

  // 按时间排序，LRC 里顺序不保证
  lines.sort((a, b) => a.time - b.time)
  return { lines, meta }
}

/**
 * 解析行内的逐字标记 `<mm:ss.xx>字`。
 *
 * 每个标记管它后面到下一个标记之间的文字；没有标记时返回 undefined，
 * 渲染层据此决定用逐字时间轴还是整行均分。
 */
function parseWords(line: string): LyricWord[] | undefined {
  WORD_TAG.lastIndex = 0
  const marks: Array<{ time: number; start: number; end: number }> = []
  let match: RegExpExecArray | null = WORD_TAG.exec(line)
  while (match !== null) {
    const ms = toMs(match[1], match[2], match[3])
    if (Number.isFinite(ms)) marks.push({ time: ms, start: match.index, end: match.index + match[0].length })
    match = WORD_TAG.exec(line)
  }
  if (marks.length === 0) return undefined
  const words: LyricWord[] = []
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].end
    const to = i + 1 < marks.length ? marks[i + 1].start : line.length
    const text = line.slice(from, to)
    if (text) words.push({ time: marks[i].time, text })
  }
  return words.length > 0 ? words : undefined
}

/**
 * 二分查找当前时间应该高亮哪一行。
 * 返回 -1 表示还没到第一句（前奏）。
 */
export function findCurrentLine(lines: LyricLine[], timeMs: number): number {
  if (lines.length === 0) return -1
  if (timeMs < lines[0].time) return -1
  let lo = 0
  let hi = lines.length - 1
  let result = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= timeMs) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return result
}
