import { describe, expect, it } from 'vitest'
import { songKey } from '../../src/main/system/MediaWatcher'

/**
 * 歌曲标识：作为"手动指定歌词"的键。
 *
 * 要求：同一首歌在不同播放器/不同时刻报出的标题有大小写、空格、
 * 全半角差异时，仍应命中同一条指定，否则用户会反复重新指定。
 */
describe('songKey', () => {
  it('标题与歌手都被归一化', () => {
    expect(songKey('莫忙', '乡野低频')).toBe(songKey('  莫忙 ', '乡野低频  '))
  })

  it('大小写不敏感', () => {
    expect(songKey('Left Alone', 'MIKS')).toBe(songKey('left alone', 'miks'))
  })

  it('只有歌名（歌手为空）也能生成稳定的键', () => {
    const a = songKey('莫忙', '')
    const b = songKey('莫忙', '')
    expect(a).toBe(b)
    // 有歌手和无歌手必须是不同的键，否则会把不同版本混为一谈
    expect(a).not.toBe(songKey('莫忙', '乡野低频'))
  })

  it('不同歌曲不会碰撞', () => {
    expect(songKey('情歌', '梁静茹')).not.toBe(songKey('情歌', '陈绮贞'))
  })

  it('空标题返回空键，调用方可据此跳过', () => {
    expect(songKey('', '')).toBe('\u0000')
  })
})
