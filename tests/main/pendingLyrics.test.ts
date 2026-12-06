import { describe, expect, it } from 'vitest'
import { scoreLyricName } from '../../src/main/system/MediaWatcher'

/**
 * 占位歌词（pending 子目录）。
 *
 * 背景：很多歌只有占位歌词（[by:待补充歌词] + 一行歌名），没有时间轴。
 * 把它们和正式歌词混在同一个目录里，会导致"歌词文件数看着很多，
 * 实际能跟唱的只有一部分"，排查起来很费劲。
 *
 * 所以挪进 lyrics/pending/ 子目录。匹配逻辑对两个目录一视同仁，
 * 占位歌词仍然能让界面显示歌名，只是不参与"已完善"的统计。
 */
describe('占位歌词的匹配', () => {
  it('占位文件按普通文件名参与匹配', () => {
    // 文件名本身就是完整的「歌手 - 歌名」，评分应与正式歌词一致
    expect(scoreLyricName('LookLook Piano - 亲爱的你啊 (钢琴版).lrc', '亲爱的你啊', '')).toBeGreaterThan(0)
  })

  it('占位文件的扩展名判断不区分大小写', () => {
    expect(scoreLyricName('莫忙.LRC', '莫忙', '')).toBeGreaterThan(0)
  })

  it('占位不等于随便匹配：无关文件仍是 0 分', () => {
    expect(scoreLyricName('完全不相干.lrc', '莫忙', '')).toBe(0)
  })
})
