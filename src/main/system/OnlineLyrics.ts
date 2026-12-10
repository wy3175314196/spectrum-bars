/**
 * 在线歌词：从酷狗的歌词接口按「歌手 - 歌名」查候选，下载最像的那条。
 *
 * 两个接口都是非官方的（网上流传的抓包结果），随时可能失效；
 * 所以每一步都做了校验与超时，任何一步不成立就返回 null，绝不抛给上层。
 *
 *   搜索  http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=…&duration=…
 *   下载  http://lyrics.kugou.com/download?ver=1&client=pc&id=…&accesskey=…&fmt=lrc&charset=utf8
 *
 * 下载到的内容是 base64 的 LRC 文本，解码后应当含有 [mm:ss.xx] 时间轴。
 */

/** 单次请求超时（毫秒） */
const TIMEOUT_MS = 8000

const SEARCH_URL = 'http://lyrics.kugou.com/search'
const DOWNLOAD_URL = 'http://lyrics.kugou.com/download'

export interface OnlineCandidate {
  id: string
  accesskey: string
  song: string
  singer: string
  duration: number
  score: number
}

/** 与主进程其它地方一致的归一化：去空白、转小写 */
function normalize(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

/**
 * 从候选里挑最像的那条。
 *
 * 优先「歌名对得上且歌手也对得上」，其次看接口给的 score。
 * 宁可挑不到也不要张冠李戴：返回 null 时上层就不下载。
 */
export function pickCandidate(
  candidates: OnlineCandidate[],
  title: string,
  artist: string
): OnlineCandidate | null {
  if (candidates.length === 0) return null
  const wantTitle = normalize(title)
  const wantArtist = normalize(artist)
  let best: OnlineCandidate | null = null
  let bestRank = -1
  for (const candidate of candidates) {
    const song = normalize(candidate.song)
    const singer = normalize(candidate.singer)
    // 歌名必须对得上；歌手为空时只按歌名比
    if (song !== wantTitle) continue
    const artistOk = wantArtist.length === 0 || singer.includes(wantArtist) || wantArtist.includes(singer)
    const rank = (artistOk ? 1000 : 0) + candidate.score
    if (rank > bestRank) {
      bestRank = rank
      best = candidate
    }
  }
  return best
}

/** 解码下载内容；不是合法的 base64 LRC 时返回 null */
export function decodeLyric(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null
  const content = (payload as { content?: unknown }).content
  if (typeof content !== 'string' || content.length === 0) return null
  const text = Buffer.from(content, 'base64').toString('utf8')
  // 没有时间轴的「歌词」没有意义（纯文本介绍、广告）
  return /\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\]/.test(text) ? text : null
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) return null
  return (await response.json()) as unknown
}

/** 搜索候选；失败返回空数组 */
export async function searchLyrics(keyword: string, durationMs: number): Promise<OnlineCandidate[]> {
  const url =
    `${SEARCH_URL}?ver=1&man=yes&client=pc` +
    `&keyword=${encodeURIComponent(keyword)}` +
    `&duration=${Math.max(0, Math.round(durationMs))}&hash=`
  const json = await getJson(url)
  if (typeof json !== 'object' || json === null) return []
  const raw = (json as { candidates?: unknown }).candidates
  if (!Array.isArray(raw)) return []
  const out: OnlineCandidate[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const c = item as Record<string, unknown>
    if (typeof c.id !== 'string' || typeof c.accesskey !== 'string') continue
    out.push({
      id: c.id,
      accesskey: c.accesskey,
      song: typeof c.song === 'string' ? c.song : '',
      singer: typeof c.singer === 'string' ? c.singer : '',
      duration: Number(c.duration) || 0,
      score: Number(c.score) || 0
    })
  }
  return out
}

/** 按 id + accesskey 下载并解码；失败返回 null */
export async function downloadLyric(id: string, accesskey: string): Promise<string | null> {
  const url =
    `${DOWNLOAD_URL}?ver=1&client=pc` +
    `&id=${encodeURIComponent(id)}&accesskey=${encodeURIComponent(accesskey)}` +
    '&fmt=lrc&charset=utf8'
  const json = await getJson(url)
  return json === null ? null : decodeLyric(json)
}

/**
 * 一站式：按「歌手 - 歌名」查、挑、下载。
 *
 * 拿不到（网络不通、接口失效、没有对得上的候选）时返回 null，调用方应当就此作罢，
 * 不要反复重试同一首歌。
 */
export async function fetchLyrics(title: string, artist: string, durationMs: number): Promise<string | null> {
  const keyword = artist ? `${artist} - ${title}` : title
  const candidates = await searchLyrics(keyword, durationMs)
  const best = pickCandidate(candidates, title, artist)
  if (!best) return null
  return downloadLyric(best.id, best.accesskey)
}
