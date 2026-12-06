import { describe, expect, it } from 'vitest'
import { PcmRing } from '../../src/renderer/capture/pcmRing'

/**
 * 环形缓冲的积压上限。
 *
 * 背景：worklet 按 AudioContext 采样率稳定消费，生产端偶尔快于消费
 * （IPC 抖动、音频线程饥饿）就会产生积压。消费速度**不会**因为积压而加快，
 * 所以积压一旦形成就永久存在并持续增长 —— 表现为「频谱越来越跟不上音乐」。
 *
 * 实测曾涨到 12800 样本（约 267ms），因此必须有上限。
 */
describe('PcmRing 积压上限', () => {
  it('不设上限时行为不变', () => {
    const ring = new PcmRing(16)
    ring.push(new Float32Array(10))
    expect(ring.available).toBe(10)
  })

  it('超过上限时丢弃最旧的数据', () => {
    const ring = new PcmRing(64)
    ring.push(new Float32Array(40), 20)
    expect(ring.available).toBe(20)
  })

  it('裁剪后读到的确实是最新的样本', () => {
    const ring = new PcmRing(64)
    // 写入 1..40，上限 5 → 应保留最后 5 个（36..40）
    const data = new Float32Array(40)
    for (let i = 0; i < 40; i++) data[i] = i + 1
    ring.push(data, 5)
    expect(ring.available).toBe(5)
    const out: number[] = []
    for (let i = 0; i < 5; i++) out.push(ring.read())
    expect(out).toEqual([36, 37, 38, 39, 40])
  })

  it('积压在上限以内时不裁剪', () => {
    const ring = new PcmRing(64)
    ring.push(new Float32Array(10), 20)
    expect(ring.available).toBe(10)
    ring.push(new Float32Array(5), 20)
    expect(ring.available).toBe(15)
  })

  it('上限为 0 表示不限制（兼容旧调用）', () => {
    const ring = new PcmRing(64)
    ring.push(new Float32Array(40), 0)
    expect(ring.available).toBe(40)
  })

  it('反复超限也稳定在上限附近，不会累积', () => {
    const ring = new PcmRing(256)
    for (let i = 0; i < 50; i++) ring.push(new Float32Array(30), 20)
    expect(ring.available).toBeLessThanOrEqual(20)
  })
})
