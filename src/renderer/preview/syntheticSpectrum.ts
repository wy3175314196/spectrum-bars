/**
 * 合成频谱信号。
 *
 * 设置面板的实时预览没有真实音频可用，但空画布看不出任何效果，
 * 所以这里用一段确定性的合成信号驱动渲染层：它有稳定的节拍，
 * 低频随鼓点起伏，中高频有持续但不均匀的能量，视觉上接近真实音乐。
 *
 * 全部是**时间的连续函数**：没有逐帧随机数，也没有逐帧量化，
 * 因此相邻两帧之间不会乱跳 —— 预览抖动会让人误以为渲染坏了。
 *
 * 这一层不碰 DOM 与 AudioContext，可以在 Node 里直接单测。
 */

/** 节拍周期（秒）：底鼓每 0.5 秒一下 */
export const BEAT_PERIOD = 0.5

/** 音符间隔（秒）：一拍一个音 */
const NOTE_INTERVAL = 0.5

/** 踩镲间隔（秒）：八分音符 */
const HAT_INTERVAL = 0.25

/** pulse 的半衰期（秒）：每过这么久强度减半 */
export const PULSE_HALF_LIFE = 0.14

/** 同时可能发声的音符上限（够用即可，再早的早已衰减完） */
const MAX_ACTIVE_NOTES = 5

/** 一个和弦持续的拍数 */
const CHORD_BEATS = 4

/**
 * 音阶位置（归一化频率位置）。
 *
 * 柱序号按对数分布映射频率，所以这里等间距的音阶位置
 * 在听感上正好是一组半音阶，不会出现"某一频段永远是空的"。
 */
const SCALE: readonly number[] = [0.02, 0.105, 0.19, 0.275, 0.36, 0.445, 0.53, 0.615, 0.7, 0.785, 0.87, 0.95]

/** 固定音型（音阶级数）：琶音感，循环播放 */
const ARP: readonly number[] = [0, 3, 5, 7, 5, 3, 8, 10]

/** 持续低音的位置与宽度：给低频一段不会断的能量 */
const DRONE_CENTER = 0.11
const DRONE_WIDTH = 0.1

function clamp01(v: number): number {
  if (v < 0) return 0
  if (v > 1) return 1
  return v
}

/** 平滑阶跃：两端一阶导为 0，用来做包络不会有折角 */
function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

/** 32 位整数散列：只做整数运算，跨平台结果一致 */
function hash32(n: number): number {
  let x = n | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = x ^ (x >>> 16)
  return x >>> 0
}

/** 距离上一个鼓点过去了多久（秒） */
export function beatPhase(t: number): number {
  return t - Math.floor(t / BEAT_PERIOD) * BEAT_PERIOD
}

/**
 * 周期末尾的收尾窗：让节拍相关量在交界处归零。
 *
 * 不加这个窗，鼓点包络会在下一拍瞬间从残留值跳回峰值。
 */
function beatTail(phase: number): number {
  return 1 - smoothstep(BEAT_PERIOD * 0.8, BEAT_PERIOD, phase)
}

/**
 * 底鼓包络：极快的起音 + 指数衰减。
 *
 * 起音走 smoothstep 而不是直接置 1，保证鼓点落下时柱高是连续的。
 */
export function kickAt(t: number): number {
  const phase = beatPhase(t)
  const attack = smoothstep(0, 0.012, phase)
  return attack * Math.exp(-phase / 0.11) * beatTail(phase)
}

/** 踩镲：八分音符，短促的高频点缀 */
function hatAt(t: number): number {
  const phase = t - Math.floor(t / HAT_INTERVAL) * HAT_INTERVAL
  const attack = smoothstep(0, 0.008, phase)
  const tail = 1 - smoothstep(HAT_INTERVAL * 0.8, HAT_INTERVAL, phase)
  return attack * Math.exp(-phase / 0.06) * tail
}

/**
 * 鼓点冲击强度：命中瞬间为 1，随后按半衰期衰减。
 */
export function pulseAt(t: number): number {
  const phase = beatPhase(t)
  const decay = 2 ** (-phase / PULSE_HALF_LIFE)
  return clamp01(decay * beatTail(phase))
}

/**
 * 情绪强度 0..1：跟着鼓点起伏，再叠一层缓慢的段落变化。
 */
export function moodAt(t: number): number {
  const slow = 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 7.3)
  return clamp01(0.16 + 0.4 * kickAt(t) + 0.3 * slow)
}

/** 持续低音：给低频一段不会断的能量 */
function droneAt(t: number): number {
  return (0.2 + 0.1 * Math.sin(t * 0.83 + 1.1)) * (0.8 + 0.2 * Math.sin(t * 0.31))
}

/** 音高位置：琶音音型 + 每 4 拍一次的移调 */
function noteCenter(m: number): number {
  const chord = Math.floor(m / CHORD_BEATS)
  const shift = hash32(Math.imul(chord, 7919)) % 5
  const degree = ARP[m % ARP.length]
  const index = (degree + shift) % SCALE.length
  return SCALE[index]
}

/** 低音更宽、高音更窄 */
function noteWidth(center: number): number {
  return 0.07 + (1 - center) * 0.05
}

/** 低音衰减更慢、高音更短促 */
function noteTau(center: number): number {
  return 0.5 - center * 0.18
}

/** 力度：整体随音高递减，再叠一点确定性的抖动 */
function noteAmp(m: number, center: number): number {
  const jitter = (hash32(Math.imul(m, 2654435761)) % 1000) / 1000
  return (0.36 + jitter * 0.24) * (0.95 - center * 0.35)
}

/** 一帧的频谱数据 */
export interface SpectrumFrame {
  /** 0..1 的柱高数组；长度 ≥ 柱数，由调用方复用以避免每帧分配 */
  levels: Float32Array
  /** 情绪强度 0..1 */
  mood: number
  /** 本帧是否落在鼓点上 */
  onset: boolean
  /** 鼓点冲击强度 0..1 */
  pulse: number
}

/** 参与叠加的音符槽位（对象复用，避免每帧新建） */
interface NoteSlot {
  center: number
  width: number
  amp: number
}

/**
 * 按时间推进的合成信号源。
 *
 * 时间由调用方推进（advance），这样帧率波动不会破坏信号本身的连续性：
 * 掉一帧只是少画一帧，而不是信号跳一大步。
 */
export class SyntheticSpectrum {
  private time = 0
  private lastBeat = -1
  private readonly frame: SpectrumFrame = {
    levels: new Float32Array(0),
    mood: 0,
    onset: false,
    pulse: 0
  }
  private readonly slots: NoteSlot[] = Array.from({ length: MAX_ACTIVE_NOTES }, () => ({
    center: 0,
    width: 0,
    amp: 0
  }))
  private slotCount = 0

  /** 当前时间（秒） */
  get currentTime(): number {
    return this.time
  }

  /** 推进时间；非法值直接忽略，避免 NaN 污染整条信号 */
  advance(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return
    this.time += dt
  }

  /** 回到起点 */
  reset(): void {
    this.time = 0
    this.lastBeat = -1
  }

  /**
   * 采样一帧。
   *
   * @param count 柱数
   * @param out 复用的柱高数组，长度需 ≥ count
   * @returns 帧数据；返回的是同一个对象，不会每帧新建
   */
  sample(count: number, out: Float32Array): SpectrumFrame {
    const t = this.time
    const beat = Math.floor(t / BEAT_PERIOD)
    const onset = beat !== this.lastBeat
    if (onset) this.lastBeat = beat

    this.fill(t, count, out)

    this.frame.levels = out
    this.frame.mood = moodAt(t)
    this.frame.onset = onset
    this.frame.pulse = pulseAt(t)
    return this.frame
  }

  /** 收集当前还在发声的音符（复用槽位，不分配） */
  private collect(t: number): void {
    const last = Math.floor(t / NOTE_INTERVAL)
    let n = 0
    for (let k = 0; k < MAX_ACTIVE_NOTES; k++) {
      const m = last - k
      if (m < 0) break
      const age = t - m * NOTE_INTERVAL
      const center = noteCenter(m)
      const slot = this.slots[n]
      slot.center = center
      slot.width = noteWidth(center)
      // 起音 + 指数衰减：音符开始与结束都是连续的
      const env = smoothstep(0, 0.012, age) * Math.exp(-age / noteTau(center))
      slot.amp = noteAmp(m, center) * env
      n++
    }
    this.slotCount = n
  }

  /** 逐柱计算能量 */
  private fill(t: number, count: number, out: Float32Array): void {
    this.collect(t)
    const kick = kickAt(t)
    const hat = hatAt(t)
    const drone = droneAt(t)
    for (let i = 0; i < count; i++) {
      const p = count > 1 ? i / (count - 1) : 0
      let energy = 0

      // 底鼓：集中在最低的一小段
      const kickMask = Math.exp(-0.5 * (p / 0.13) ** 2)
      energy += kick * kickMask * 0.92

      // 持续低音
      const droneMask = Math.exp(-0.5 * ((p - DRONE_CENTER) / DRONE_WIDTH) ** 2)
      energy += drone * droneMask

      // 琶音音符
      for (let s = 0; s < this.slotCount; s++) {
        const slot = this.slots[s]
        const d = (p - slot.center) / slot.width
        energy += slot.amp * Math.exp(-0.5 * d * d)
      }

      // 踩镲：中高频的短促点缀
      const hatMask = smoothstep(0.4, 0.72, p)
      energy += hat * hatMask * 0.1

      // 空气感：每一根柱子都有一点底噪，高频略多
      energy += 0.05 * (0.5 + 0.5 * Math.sin(t * 11.7 + i * 0.83)) * (0.35 + 0.75 * p)

      out[i] = clamp01(energy)
    }
  }
}
