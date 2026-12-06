/**
 * 扫描一个音频文件夹，把"没有对应歌词"的歌名补成占位 .lrc。
 *
 * 用途：歌词目录现在放在程序文件夹里方便管理，但用户手上往往有一批歌
 * 还没有歌词。先把歌名落成 .lrc，目录里就能看到"还差哪些"，
 * 之后往对应文件里补时间轴即可。
 *
 * 用法：
 *   node scripts/fill-missing-lyrics.mjs --dry           # 只报告，不写文件
 *   node scripts/fill-missing-lyrics.mjs                 # 实际写入
 *   node scripts/fill-missing-lyrics.mjs --source <dir> --lyrics <dir>
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const dry = args.includes('--dry')
const sourceDir = flag('source', 'C:\\Users\\0.0\\Desktop\\mp3')
const lyricsDir = flag('lyrics', join(root, 'lyrics'))

/** 与程序一致的归一化：去扩展名、去空白、转小写 */
function indexKey(value) {
  return value
    .replace(/\.(mp3|flac|wav|m4a|aac|ogg|lrc)$/i, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

/** 从文件名拆出歌手与歌名：优先按第一个 " - " 切 */
function splitName(base) {
  const idx = base.indexOf(' - ')
  if (idx <= 0) return { artist: '', title: base.trim() }
  return { artist: base.slice(0, idx).trim(), title: base.slice(idx + 3).trim() }
}

function listFiles(dir, pattern) {
  try {
    return readdirSync(dir).filter(n => pattern.test(n))
  } catch {
    return []
  }
}

if (!existsSync(sourceDir)) {
  console.error(`[fill] 源目录不存在：${sourceDir}`)
  process.exit(1)
}
if (!dry && !existsSync(lyricsDir)) mkdirSync(lyricsDir, { recursive: true })

const audio = listFiles(sourceDir, /\.(mp3|flac|wav|m4a|aac|ogg)$/i)
const lyricNames = listFiles(lyricsDir, /\.lrc$/i)
const lyricKeys = new Set(lyricNames.map(n => indexKey(n)))
const lyricKeysRaw = lyricNames.map(n => indexKey(n))

/** 判断某首歌是否已有歌词：文件名相同，或歌词名以「 - 歌名」结尾 */
function hasLyrics(base) {
  const key = indexKey(base)
  if (lyricKeys.has(key)) return true
  const { title } = splitName(base)
  const titleKey = indexKey(title)
  if (!titleKey) return false
  return lyricKeysRaw.some(k => k === titleKey || k.endsWith(`-${titleKey}`))
}

const missing = []
for (const name of audio) {
  const base = name.replace(/\.(mp3|flac|wav|m4a|aac|ogg)$/i, '')
  if (hasLyrics(base)) continue
  missing.push(base)
}

console.log(`[fill] 音频 ${audio.length} 个，现有歌词 ${lyricNames.length} 个`)
console.log(`[fill] 缺歌词 ${missing.length} 个`)

let written = 0
for (const base of missing) {
  const { artist, title } = splitName(base)
  const target = join(lyricsDir, `${base}.lrc`)
  if (existsSync(target)) continue
  // 占位内容：把歌名本身作为唯一一行歌词，并把歌手/标题写进元信息。
  // 这样它既能被程序识别为"已匹配"，也能一眼看出这是待补的空壳。
  const lines = [
    `[ti:${title}]`,
    ...(artist ? [`[ar:${artist}]`] : []),
    '[by:待补充歌词]',
    '',
    `[00:00.00]${title}`
  ]
  if (!dry) {
    writeFileSync(target, lines.join('\r\n'), 'utf8')
    written++
  }
  console.log(`  ${dry ? '待建' : '已建'} ${base}.lrc`)
}

console.log(`[fill] ${dry ? '演练完成，未写入' : `写入 ${written} 个占位歌词`}`)
