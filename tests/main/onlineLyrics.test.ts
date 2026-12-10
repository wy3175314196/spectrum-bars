import { describe, expect, it } from 'vitest'
import { decodeLyric, pickCandidate } from '../../src/main/system/OnlineLyrics'

const candidate = (over: Partial<Parameters<typeof pickCandidate>[0][number]> = {}) => ({
  id: '1',
  accesskey: 'k',
  song: '晴天',
  singer: '周杰伦',
  duration: 210000,
  score: 60,
  ...over
})

describe('pickCandidate', () => {
  it('没有候选时返回 null', () => {
    expect(pickCandidate([], '晴天', '周杰伦')).toBeNull()
  })

  it('歌名对不上的一律不选（宁可不显示也不错配）', () => {
    expect(pickCandidate([candidate({ song: '七里香' })], '晴天', '周杰伦')).toBeNull()
  })

  it('歌手也对得上的优先', () => {
    const list = [
      candidate({ id: 'a', singer: '别人', score: 90 }),
      candidate({ id: 'b', singer: '周杰伦', score: 10 })
    ]
    expect(pickCandidate(list, '晴天', '周杰伦')?.id).toBe('b')
  })

  it('没有歌手信息时只按歌名与 score 选', () => {
    const list = [candidate({ id: 'a', score: 20 }), candidate({ id: 'b', score: 80 })]
    expect(pickCandidate(list, '晴天', '')?.id).toBe('b')
  })

  it('忽略大小写与空白差异', () => {
    expect(pickCandidate([candidate({ song: '晴 天', singer: '周 杰伦' })], '晴天', '周杰伦')).not.toBeNull()
  })
})

describe('decodeLyric', () => {
  it('解码 base64 并要求带时间轴', () => {
    const text = '[00:00.00]第一句\n[00:05.00]第二句'
    const payload = { content: Buffer.from(text, 'utf8').toString('base64') }
    expect(decodeLyric(payload)).toBe(text)
  })

  it('没有时间轴的内容判为无效（广告、纯文本介绍）', () => {
    const payload = { content: Buffer.from('本歌词由某某提供', 'utf8').toString('base64') }
    expect(decodeLyric(payload)).toBeNull()
  })

  it('结构不对或内容为空时返回 null', () => {
    expect(decodeLyric(null)).toBeNull()
    expect(decodeLyric({})).toBeNull()
    expect(decodeLyric({ content: '' })).toBeNull()
    expect(decodeLyric({ content: 123 })).toBeNull()
  })
})
