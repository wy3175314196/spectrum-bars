/**
 * 歌词时间轴对齐的核心算法（纯函数，不依赖 ffmpeg 与文件系统）。
 *
 * 思路是「半自动初稿」：
 *   1. 把音频折成 10ms 一跳的能量包络
 *   2. 从包络里找起音（能量突增），并确定有人声/乐器活动的区间
 *   3. 把歌词行在区间内均分，再各自吸附到最近的起音上
 *
 * 均分保证「不会漏行」，吸附保证「卡在拍点上」；
 * 结果一定需要人工过一遍，所以写盘时会把 [by:] 标成「自动对齐初稿」。
 */

/** 包络的时间分辨率：10ms 一跳，足够定位到句子级别 */
export const HOP_MS = 10

/** 计算 RMS 能量包络；每跳取 20ms 的窗口 */
export function computeEnvelope(pcm, sampleRate) {
  const hop = Math.max(1, Math.round((sampleRate * HOP_MS) / 1000))
  const frames = Math.floor(pcm.length / hop)
  const env = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    const start = f * hop
    const end = Math.min(pcm.length, start + hop * 2)
    let sum = 0
    for (let i = start; i < end; i++) sum += pcm[i] * pcm[i]
    env[f] = Math.sqrt(sum / Math.max(1, end - start))
  }
  return env
}

/**
 * 起音检测：相邻两跳的能量差超过阈值就算一次起音。
 *
 * 阈值取「峰值能量的 6%」与绝对下限的较大者：太松会把每个字都当起音，
 * 太紧又只抓得到鼓点。refractory 防止同一个音被连判多次。
 */
export function detectOnsets(env, { refractoryMs = 250, minRise = 0.01 } = {}) {
  let peak = 0
  for (let i = 0; i < env.length; i++) if (env[i] > peak) peak = env[i]
  if (peak <= 0) return []
  const threshold = Math.max(minRise, peak * 0.06)
  const refractory = Math.max(1, Math.round(refractoryMs / HOP_MS))
  const onsets = []
  let last = -refractory
  for (let i = 1; i < env.length; i++) {
    if (env[i] - env[i - 1] > threshold && i - last >= refractory) {
      onsets.push(i * HOP_MS)
      last = i
    }
  }
  return onsets
}

/** 有声音活动的区间：包络第一次与最后一次超过「峰值 × floorRatio」 */
export function activeSpan(env, { floorRatio = 0.08 } = {}) {
  let peak = 0
  for (let i = 0; i < env.length; i++) if (env[i] > peak) peak = env[i]
  if (peak <= 0) return null
  const floor = peak * floorRatio
  let first = -1
  let last = -1
  for (let i = 0; i < env.length; i++) {
    if (env[i] <= floor) continue
    if (first < 0) first = i
    last = i
  }
  return first < 0 ? null : { startMs: first * HOP_MS, endMs: last * HOP_MS }
}

/**
 * 给每一行歌词分配起始时间（毫秒）。
 *
 * @param lineCount 歌词行数
 * @param span 活动区间；null 时返回空数组（没有可依据的音频）
 * @param onsets 起音时间表，用于吸附
 * @param snapMs 允许吸附的最大距离；超出就保留均分值
 * @param minGapMs 两行之间的最小间隔，避免吸附后挤在一起
 */
export function alignLines({ lineCount, span, onsets, snapMs = 800, minGapMs = 300 }) {
  if (lineCount <= 0 || !span || span.endMs <= span.startMs) return []
  const slot = (span.endMs - span.startMs) / lineCount
  const out = []
  for (let i = 0; i < lineCount; i++) {
    let t = span.startMs + i * slot
    let best = null
    let bestDist = Infinity
    for (const onset of onsets) {
      const dist = Math.abs(onset - t)
      if (dist < bestDist) {
        bestDist = dist
        best = onset
      }
    }
    if (best !== null && bestDist <= snapMs) t = best
    const prev = out[out.length - 1]
    if (prev !== undefined && t < prev + minGapMs) t = prev + minGapMs
    out.push(Math.round(t))
  }
  return out
}

/** 毫秒 → LRC 时间戳 [mm:ss.xx] */
export function formatTimestamp(ms) {
  const total = Math.max(0, Math.round(ms / 10))
  const cs = total % 100
  const seconds = Math.floor(total / 100) % 60
  const minutes = Math.floor(total / 6000)
  return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`
}

/**
 * 把纯文本歌词拆成行：去掉空行、LRC 元信息标签与已有的时间戳。
 *
 * 已经带时间戳的文本会被重新对齐 —— 想保留原时间轴就别用这个脚本。
 */
export function parseTextLines(text) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !/^\[[a-z]+:.*\]$/i.test(line))
    .map(line => line.replace(/^(\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\])+/, '').trim())
    .filter(line => line.length > 0)
}
