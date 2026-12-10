import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  baseNameOf,
  decryptKrc,
  findKugouLyricFile,
  importKugouLyrics,
  krcToLrc,
  readKugouLyric,
  sameSong
} from '../../src/main/system/KugouLyrics'

const KEY = Buffer.from([
  0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69
])

/** 造一个和酷狗同格式的 KRC 文件内容 */
function makeKrc(text: string): Buffer {
  const plain = deflateSync(Buffer.from(text, 'utf8'))
  for (let i = 0; i < plain.length; i++) plain[i] ^= KEY[i % KEY.length]
  return Buffer.concat([Buffer.from('krc1', 'latin1'), plain])
}

const KRC_SAMPLE = `[id:123]
[ar:测试歌手]
[ti:测试歌曲]
[offset:0]
[1000,2000]<0,500,-1>第一<500,500,-1>句
[4000,2000]<0,400,-1>第二句`

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kugou-lyrics-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  delete process.env.SPECTRUM_KUGOU_LYRIC
})

describe('decryptKrc', () => {
  it('能解开按同一算法加密的文件', () => {
    expect(decryptKrc(makeKrc(KRC_SAMPLE))).toBe(KRC_SAMPLE)
  })

  it('不是 krc1 文件头时返回 null', () => {
    expect(decryptKrc(Buffer.from('nope-not-krc'))).toBeNull()
  })

  it('内容损坏时返回 null 而不是抛错', () => {
    expect(decryptKrc(Buffer.concat([Buffer.from('krc1', 'latin1'), Buffer.from([1, 2, 3])]))).toBeNull()
  })
})

describe('krcToLrc', () => {
  it('转成 LRC 并保留逐字时间轴', () => {
    const lrc = krcToLrc(KRC_SAMPLE)
    expect(lrc).toContain('[ar:测试歌手]')
    expect(lrc).toContain('[ti:测试歌曲]')
    // 行级时间戳 + 每个字自己的时间
    expect(lrc).toContain('[00:01.00]<00:01.00>第一<00:01.50>句')
    expect(lrc).toContain('[00:04.00]<00:04.00>第二句')
    // 不认识的标签（id）不该带进来
    expect(lrc).not.toContain('[id:')
  })

  it('没有逐字标记的行原样输出', () => {
    expect(krcToLrc('[1000,2000]普通一行')).toBe('[00:01.00]普通一行')
  })

  it('空行与没有正文的行被丢掉', () => {
    expect(krcToLrc('[1000,2000]<0,500,-1>\n\n')).toBe('')
  })
})

describe('baseNameOf', () => {
  it('KRC 文件名去掉 hash 与 id 后缀', () => {
    const name = '周杰伦 - 晴天-bdcf63d4b82b75893833e36467a18009-53521898-00000000.krc'
    expect(baseNameOf(name)).toBe('周杰伦 - 晴天')
  })

  it('LRC 文件名去掉扩展名', () => {
    expect(baseNameOf('周杰伦 - 晴天.lrc')).toBe('周杰伦 - 晴天')
  })

  it('其它文件返回 null', () => {
    expect(baseNameOf('cover.jpg')).toBeNull()
  })
})

describe('findKugouLyricFile', () => {
  it('优先「歌手 - 歌名」完全一致，其次只看歌名', () => {
    const dir = tempDir()
    writeFileSync(join(dir, '别人 - 晴天.lrc'), '[00:00.00]x')
    writeFileSync(join(dir, '周杰伦 - 晴天.lrc'), '[00:00.00]x')
    expect(findKugouLyricFile([dir], '晴天', '周杰伦')).toBe(join(dir, '周杰伦 - 晴天.lrc'))
    // 歌手对不上时，任何「歌手 - 晴天」都能用（先遇到哪个算哪个）
    const any = findKugouLyricFile([dir], '晴天', '不认识的人')
    expect(any).not.toBeNull()
    expect(any?.endsWith('晴天.lrc')).toBe(true)
  })

  it('短歌名不做包含匹配（避免「雨」匹配到「夜雨时」）', () => {
    const dir = tempDir()
    writeFileSync(join(dir, '夜雨时.lrc'), '[00:00.00]x')
    expect(findKugouLyricFile([dir], '雨', '')).toBeNull()
  })

  it('长歌名允许包含匹配', () => {
    const dir = tempDir()
    writeFileSync(join(dir, '歌手 - 晴天（电影版）.lrc'), '[00:00.00]x')
    expect(findKugouLyricFile([dir], '晴天（电影版）', '歌手')).not.toBeNull()
  })

  it('没有匹配时返回 null', () => {
    expect(findKugouLyricFile([tempDir()], '不存在的歌', '')).toBeNull()
  })
})

describe('readKugouLyric / importKugouLyrics', () => {
  it('从缓存目录读出并转成 LRC', () => {
    const dir = tempDir()
    process.env.SPECTRUM_KUGOU_LYRIC = dir
    writeFileSync(
      join(dir, '测试歌手 - 测试歌曲-bdcf63d4b82b75893833e36467a18009-53521898-00000000.krc'),
      makeKrc(KRC_SAMPLE)
    )
    const lrc = readKugouLyric('测试歌曲', '测试歌手')
    expect(lrc).toContain('[00:01.00]<00:01.00>第一<00:01.50>句')
  })

  it('导入到歌词目录：新增、跳过已存在、坏文件算失败', async () => {
    const source = tempDir()
    const target = tempDir()
    process.env.SPECTRUM_KUGOU_LYRIC = source
    writeFileSync(join(source, '甲 - 一.lrc'), '[00:00.00]一')
    writeFileSync(
      join(source, '乙 - 二-bdcf63d4b82b75893833e36467a18009-53521898-00000000.krc'),
      makeKrc(KRC_SAMPLE)
    )
    writeFileSync(join(source, '丙 - 三.lrc'), '没有时间轴的文本')
    writeFileSync(join(target, '甲 - 一.lrc'), '[00:00.00]已有')

    const stats = await importKugouLyrics(target)
    expect(stats.imported).toBe(1)
    expect(stats.skipped).toBe(1)
    expect(stats.failed).toBe(1)
    expect(readFileSync(join(target, '乙 - 二.lrc'), 'utf8')).toContain('[00:04.00]<00:04.00>第二句')
    // 已存在的文件不覆盖
    expect(readFileSync(join(target, '甲 - 一.lrc'), 'utf8')).toBe('[00:00.00]已有')
  })
})

describe('sameSong（同一首歌的判定）', () => {
  const song = (base: string) => {
    const idx = base.indexOf(' - ')
    return idx > 0 ? { artist: base.slice(0, idx), title: base.slice(idx + 3) } : { artist: '', title: base }
  }
  const same = (a: string, b: string): boolean => sameSong(song(a), song(b))

  it('歌手写法不同但有重叠 → 同一首', () => {
    expect(same('小时姑娘 - 道听时说', '小时姑娘、音药配方 - 道听时说')).toBe(true)
    expect(same('7CEAN_SEVENOP - TEAR PHONK', '7CEAN、SEVENOP - TEAR PHONK')).toBe(true)
    expect(same('(G)I-DLE - TOMBOY', 'i-dle (아이들) - TOMBOY')).toBe(true)
    expect(same('Aimer (エメ) - my sweetest one', 'Aimer - my sweetest one')).toBe(true)
  })

  it('歌手对不上 → 不同的歌（不能互相覆盖）', () => {
    expect(same('周杰伦 - 晴天', '别人 - 晴天')).toBe(false)
    expect(same('1 - Here With Me', 'd4vd - Here With Me')).toBe(false)
  })

  it('歌名不同 → 不同的歌', () => {
    expect(same('周杰伦 - 晴天', '周杰伦 - 七里香')).toBe(false)
  })

  it('有一边没写歌手 → 按同一首处理', () => {
    expect(same('道听时说', '小时姑娘 - 道听时说')).toBe(true)
  })
})
