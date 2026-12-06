import { describe, expect, it } from 'vitest'
import { BandMapper } from '../../src/renderer/processor/BandMapper'

const FFT = 2048
const SR = 48000
const BIN_HZ = SR / FFT

describe('BandMapper', () => {
  it('把 1kHz 的单音映射到包含它的柱上', () => {
    const count = 48
    const mapper = new BandMapper()
    mapper.configure(count, FFT, SR, 40, 16000)

    const bins = new Uint8Array(FFT / 2)
    const k = Math.round(1000 / BIN_HZ)
    bins[k - 1] = 200
    bins[k] = 255
    bins[k + 1] = 200

    const out = new Float32Array(count)
    mapper.map(bins, out)

    let best = 0
    for (let i = 1; i < count; i++) if (out[i] > out[best]) best = i
    const expected = Math.floor(Math.log(1000 / 40) / Math.log(400 ** (1 / count)))
    expect(best).toBe(expected)
    expect(out[best]).toBeCloseTo(1, 5)
  })

  it('静音输入全部为 0', () => {
    const mapper = new BandMapper()
    mapper.configure(32, FFT, SR, 40, 16000)
    const out = new Float32Array(32).fill(1)
    mapper.map(new Uint8Array(FFT / 2), out)
    expect(Array.from(out)).toEqual(new Array(32).fill(0))
  })

  it('窄于一个 bin 的频段在相邻 bin 之间线性插值', () => {
    const mapper = new BandMapper()
    mapper.configure(256, FFT, SR, 20, 20000)
    const bins = new Uint8Array(FFT / 2)
    bins[0] = 100
    bins[1] = 200

    const out = new Float32Array(256)
    mapper.map(bins, out)

    const ratio = 1000 ** (1 / 256)
    const center = (20 + 20 * ratio) / 2 / BIN_HZ
    expect(center).toBeGreaterThan(0)
    expect(center).toBeLessThan(1)
    expect(out[0]).toBeCloseTo((100 + 100 * center) / 255, 5)
  })

  it('跨多个 bin 的频段取区间内最大值', () => {
    const mapper = new BandMapper()
    mapper.configure(64, FFT, SR, 40, 16000)

    const ratio = 400 ** (1 / 64)
    const k0 = Math.ceil((40 * ratio ** 63) / BIN_HZ)
    const k1 = Math.floor(16000 / BIN_HZ)
    expect(k1 - k0).toBeGreaterThan(5)

    const bins = new Uint8Array(FFT / 2)
    bins[k0] = 40
    bins[Math.floor((k0 + k1) / 2)] = 120
    bins[k1] = 255

    const out = new Float32Array(64)
    mapper.map(bins, out)
    expect(out[63]).toBeCloseTo(1, 5)
  })
})
