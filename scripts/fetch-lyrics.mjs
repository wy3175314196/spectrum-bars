/**
 * 批量从酷狗歌词接口下载歌词。
 *
 * 扫描音频目录（或 lyrics/pending 里的占位歌词），对本地还没有歌词的歌
 * 按「歌手 - 歌名」查一次接口，挑最像的那条下载到 lyrics/。
 *
 * 用法：
 *   node scripts/fetch-lyrics.mjs --dry              # 只报告，不下载
 *   node scripts/fetch-lyrics.mjs                    # 下载全部缺的
 *   node scripts/fetch-lyrics.mjs --limit 10         # 只下前 10 首
 *   node scripts/fetch-lyrics.mjs --pending          # 只处理 lyrics/pending 里的占位歌词
 *   node scripts/fetch-lyrics.mjs --source <音频目录> --lyrics <歌词目录>
 *
 * 说明：接口是非官方的，失败就跳过；已存在的歌词不会覆盖。
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const onlyPending = args.includes('--pending')
const limit = Number(flag('limit', '0')) || 0
const sourceDir = flag('source', 'C:\\Users\\0.0\\Desktop\\mp3')
const lyricsDir = flag('lyrics', join(root, 'lyrics'))

const SEARCH_URL = 'http://lyrics.kugou.com/search'
const DOWNLOAD_URL = 'http://lyrics.kugou.com/download'
const TIMEOUT_MS = 8000
/** 两次请求之间的间隔：别把人家的接口当自己的数据库刷 */
const DELAY_MS = 400

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const normalize = value => value.replace(/\s+/g, '').toLowerCase()
const safeName = value => value.replace(/[\\/:*?"<>|]/g, '_').trim()

/** 文件名 → { artist, title }：优先按第一个 " - " 切 */
function splitName(base) {
  const idx = base.indexOf(' - ')
  if (idx <= 0) return { artist: '', title: base.trim() }
  return { artist: base.slice(0, idx).trim(), title: base.slice(idx + 3).trim() }
}

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) return null
  return response.json()
}

async function search(keyword, durationMs) {
  const url =
    `${SEARCH_URL}?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(keyword)}` +
    `&duration=${Math.max(0, Math.round(durationMs))}&hash=`
  const json = await getJson(url)
  const raw = json && Array.isArray(json.candidates) ? json.candidates : []
  return raw
    .filter(c => c && typeof c.id === 'string' && typeof c.accesskey === 'string')
    .map(c => ({
      id: c.id,
      accesskey: c.accesskey,
      song: typeof c.song === 'string' ? c.song : '',
      singer: typeof c.singer === 'string' ? c.singer : '',
      score: Number(c.score) || 0
    }))
}

/** 歌名必须对得上；歌手也对得上优先 */
function pick(candidates, title, artist) {
  const wantTitle = normalize(title)
  const wantArtist = normalize(artist)
  let best = null
  let bestRank = -1
  for (const c of candidates) {
    if (normalize(c.song) !== wantTitle) continue
    const singer = normalize(c.singer)
    const artistOk = wantArtist.length === 0 || singer.includes(wantArtist) || wantArtist.includes(singer)
    const rank = (artistOk ? 1000 : 0) + c.score
    if (rank > bestRank) {
      bestRank = rank
      best = c
    }
  }
  return best
}

async function download(id, accesskey) {
  const url =
    `${DOWNLOAD_URL}?ver=1&client=pc&id=${encodeURIComponent(id)}` +
    `&accesskey=${encodeURIComponent(accesskey)}&fmt=lrc&charset=utf8`
  const json = await getJson(url)
  if (!json || typeof json.content !== 'string' || json.content.length === 0) return null
  const text = Buffer.from(json.content, 'base64').toString('utf8')
  // 没有时间轴的内容（广告、纯文本介绍）不要
  return /\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\]/.test(text) ? text : null
}

/** 收集要处理的歌：音频文件名，或 pending 里的占位歌词 */
function collectSongs() {
  const songs = []
  if (onlyPending) {
    const pendingDir = join(lyricsDir, 'pending')
    for (const name of existsSync(pendingDir) ? readdirSync(pendingDir) : []) {
      if (!name.toLowerCase().endsWith('.lrc')) continue
      const text = readFileSync(join(pendingDir, name), 'utf8')
      const ti = /^\[ti:(.*)\]$/m.exec(text)?.[1]?.trim() ?? ''
      const ar = /^\[ar:(.*)\]$/m.exec(text)?.[1]?.trim() ?? ''
      const base = name.slice(0, -4)
      const split = splitName(base)
      songs.push({ artist: ar || split.artist, title: ti || split.title, base })
    }
    return songs
  }
  for (const name of existsSync(sourceDir) ? readdirSync(sourceDir) : []) {
    if (!/\.(mp3|flac|wav|m4a|aac|ogg)$/i.test(name)) continue
    const base = name.replace(/\.(mp3|flac|wav|m4a|aac|ogg)$/i, '')
    songs.push({ ...splitName(base), base })
  }
  return songs
}

function hasLocalLyrics({ artist, title }) {
  const candidates = [
    join(lyricsDir, `${safeName(artist ? `${artist} - ${title}` : title)}.lrc`),
    join(lyricsDir, `${safeName(title)}.lrc`)
  ]
  return candidates.some(file => existsSync(file))
}

const songs = collectSongs()
const todo = songs.filter(song => !hasLocalLyrics(song))
const targets = limit > 0 ? todo.slice(0, limit) : todo

console.log(
  `[fetch] 扫描到 ${songs.length} 首，本地已有歌词 ${songs.length - todo.length} 首，缺 ${todo.length} 首`
)
if (limit > 0 && todo.length > targets.length)
  console.log(`[fetch] 本次只处理前 ${targets.length} 首（--limit）`)
if (dry) {
  for (const song of targets) console.log(`  待下载 ${song.artist ? `${song.artist} - ` : ''}${song.title}`)
  console.log('[fetch] 演练完成，未下载')
  process.exit(0)
}

let ok = 0
let miss = 0
let fail = 0
for (const song of targets) {
  const label = `${song.artist ? `${song.artist} - ` : ''}${song.title}`
  try {
    const candidates = await search(label, 0)
    const best = pick(candidates, song.title, song.artist)
    if (!best) {
      miss++
      console.log(`  没找到 ${label}`)
      continue
    }
    await sleep(DELAY_MS)
    const text = await download(best.id, best.accesskey)
    if (!text) {
      fail++
      console.log(`  下载失败 ${label}`)
      continue
    }
    const file = join(lyricsDir, `${safeName(label)}.lrc`)
    if (existsSync(file)) {
      console.log(`  已存在，跳过 ${label}`)
      continue
    }
    writeFileSync(file, text, 'utf8')
    ok++
    console.log(`  已下载 ${label}（${text.length} 字符）`)
  } catch (err) {
    fail++
    console.log(`  出错 ${label}：${err instanceof Error ? err.message : String(err)}`)
  }
  await sleep(DELAY_MS)
}

console.log(`[fetch] 完成：下载 ${ok}，没找到 ${miss}，失败 ${fail}`)
