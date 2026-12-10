/**
 * 歌词颜色漂移：让文字颜色按很慢的周期自己变化。
 *
 * 两种情况分开处理：
 * - 有色相的颜色（蓝、粉…）：色相左右摆动，亮度与饱和度不变。
 * - 接近灰/白的颜色（默认歌词就是纯白）：没有色相可摆，染一点随时间转的色，
 *   否则「缓慢变色」在白字上根本看不出来。
 */

const TAU = Math.PI * 2
/** 一个完整摆动周期（秒）：够慢才叫"缓慢变色" */
const DRIFT_PERIOD = 24
/** 缓存键的时间粒度：颜色变化很慢，0.125 秒一档足够，省掉每帧的字符串分配 */
const STEP_PER_SECOND = 8

const cache = new Map<string, string>()

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return null
  const v = parseInt(m[1], 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h / 6, s, l]
}

function hueToRgb(p: number, q: number, t: number): number {
  let tt = t
  if (tt < 0) tt += 1
  if (tt > 1) tt -= 1
  if (tt < 1 / 6) return p + (q - p) * 6 * tt
  if (tt < 1 / 2) return q
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
  return p
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, h) * 255),
    Math.round(hueToRgb(p, q, h - 1 / 3) * 255)
  ]
}

function rgbString(r: number, g: number, b: number): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
}

/**
 * 按时间漂移后的颜色。
 *
 * @param hex 原始颜色（#rrggbb）
 * @param seconds 单调递增的秒数（一般传 performance.now() / 1000）
 * @param amount 漂移幅度 0..1；0 表示原样返回
 */
export function driftColor(hex: string, seconds: number, amount: number): string {
  if (amount <= 0) return hex
  const step = Math.round(seconds * STEP_PER_SECOND)
  const key = `${hex}|${step}|${Math.round(amount * 100)}`
  const hit = cache.get(key)
  if (hit !== undefined) return hit

  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2])
  const wave = Math.sin((seconds * TAU) / DRIFT_PERIOD)

  let out: string
  if (s < 0.06) {
    // 灰/白：染一点随时间转的色
    const hue = (((seconds / DRIFT_PERIOD) % 1) + 1) % 1
    const [ar, ag, ab] = hslToRgb(hue, 0.85, 0.6)
    const k = Math.min(0.6, 0.5 * amount * (0.6 + 0.4 * wave))
    out = rgbString(rgb[0] + (ar - rgb[0]) * k, rgb[1] + (ag - rgb[1]) * k, rgb[2] + (ab - rgb[2]) * k)
  } else {
    const hue = (h + wave * 0.16 * amount + 1) % 1
    out = rgbString(...hslToRgb(hue, s, l))
  }

  if (cache.size > 512) cache.clear()
  cache.set(key, out)
  return out
}
