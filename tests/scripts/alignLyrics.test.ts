import { describe, expect, it } from 'vitest'
import {
  activeSpan,
  alignLines,
  computeEnvelope,
  detectOnsets,
  formatTimestamp,
  parseTextLines
} from '../../scripts/lib/align-core.mjs'

/** 一段「静音 + 三次渐强的鼓点」的测试信号：16kHz，2 秒 */
function drumTrack(): Float32Array {
  const sampleRate = 16000
  const pcm = new Float32Array(sampleRate * 2)
  for (const at of [0.2, 0.9, 1.6]) {
    const start = Math.round(at * sampleRate)
    for (let i = 0; i < 1600; i++) {
      const decay = Math.exp(-i / 400)
      pcm[start + i] = Math.sin(i / 4) * decay * 0.6
    }
  }
  return pcm
}

describe('computeEnvelope', () => {
  it('静音段接近 0，有声段明显更高', () => {
    const env = computeEnvelope(drumTrack(), 16000)
    expect(env.length).toBeGreaterThan(100)
    // 0.05s 处还是静音，0.2s 处是第一个鼓点
    expect(env[5]).toBeLessThan(0.01)
    expect(env[20]).toBeGreaterThan(0.1)
  })
})

describe('detectOnsets', () => {
  it('三个鼓点各报一次，不重复报', () => {
    const env = computeEnvelope(drumTrack(), 16000)
    const onsets = detectOnsets(env)
    expect(onsets).toHaveLength(3)
    expect(onsets[0]).toBeGreaterThanOrEqual(190)
    expect(onsets[0]).toBeLessThanOrEqual(220)
  })

  it('全静音不报任何起音', () => {
    expect(detectOnsets(computeEnvelope(new Float32Array(16000), 16000))).toEqual([])
  })
})

describe('activeSpan', () => {
  it('包住第一个与最后一个鼓点', () => {
    const span = activeSpan(computeEnvelope(drumTrack(), 16000))
    expect(span).not.toBeNull()
    expect(span?.startMs).toBeGreaterThanOrEqual(190)
    expect(span?.startMs).toBeLessThanOrEqual(230)
    expect(span?.endMs).toBeGreaterThan(1600)
  })

  it('全静音返回 null', () => {
    expect(activeSpan(computeEnvelope(new Float32Array(16000), 16000))).toBeNull()
  })
})

describe('alignLines', () => {
  const span = { startMs: 1000, endMs: 5000 }

  it('没有区间或没有行时返回空', () => {
    expect(alignLines({ lineCount: 3, span: null, onsets: [] })).toEqual([])
    expect(alignLines({ lineCount: 0, span, onsets: [] })).toEqual([])
  })

  it('没有起音可吸附时按区间均分', () => {
    expect(alignLines({ lineCount: 4, span, onsets: [] })).toEqual([1000, 2000, 3000, 4000])
  })

  it('均分点附近有起音就吸附过去', () => {
    const times = alignLines({ lineCount: 4, span, onsets: [1050, 2100, 2950, 4100] })
    expect(times).toEqual([1050, 2100, 2950, 4100])
  })

  it('起音太远就不吸附', () => {
    // 第二个均分点 2000，最近的起音在 5000 之外
    expect(alignLines({ lineCount: 4, span, onsets: [5000], snapMs: 800 })[1]).toBe(2000)
  })

  it('吸附后仍保证单调与最小间隔', () => {
    const times = alignLines({ lineCount: 3, span, onsets: [1000, 1010, 1020], minGapMs: 300 })
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(300)
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(300)
  })
})

describe('formatTimestamp', () => {
  it('毫秒转 LRC 时间戳', () => {
    expect(formatTimestamp(0)).toBe('[00:00.00]')
    expect(formatTimestamp(65_430)).toBe('[01:05.43]')
    expect(formatTimestamp(-5)).toBe('[00:00.00]')
  })
})

describe('parseTextLines', () => {
  it('去掉空行、元信息与已有时间戳', () => {
    const text = ['[ti:歌名]', '', '[00:12.34]第一句', '第二句', '   ', '[ar:歌手]'].join('\n')
    expect(parseTextLines(text)).toEqual(['第一句', '第二句'])
  })
})
