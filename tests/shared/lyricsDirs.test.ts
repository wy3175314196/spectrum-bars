import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

/**
 * 歌词目录的容错。
 *
 * 背景：这些目录是用户一条条手动添加的，属于"配一次就不想再配"的数据。
 * 早先 schema 写的是 `z.array(z.string()).catch(默认空数组)`，
 * 只要数组里混进一个非法项（比如某次写入串了类型），整组就会被回落成空，
 * 表现为"歌词突然全部失灵"，而且没有任何提示。这里把该行为钉住。
 */
describe('歌词搜索目录容错', () => {
  it('正常字符串数组原样保留', () => {
    const dirs = ['D:\\lrc', 'E:\\music\\lyrics']
    expect(parseSettings({ lyrics: { searchDirs: dirs } }).lyrics.searchDirs).toEqual(dirs)
  })

  it('混入非法项时只丢坏项，好目录保留', () => {
    const parsed = parseSettings({
      lyrics: { searchDirs: ['D:\\lrc', 42, null, { path: 'x' }, 'E:\\ok'] }
    })
    expect(parsed.lyrics.searchDirs).toEqual(['D:\\lrc', 'E:\\ok'])
  })

  it('空字符串被过滤，避免出现无意义目录', () => {
    expect(parseSettings({ lyrics: { searchDirs: ['', 'D:\\lrc'] } }).lyrics.searchDirs).toEqual(['D:\\lrc'])
  })

  it('整体类型错误时才回落空数组', () => {
    expect(parseSettings({ lyrics: { searchDirs: 'not-an-array' } }).lyrics.searchDirs).toEqual([])
  })

  it('未提供时保持默认值', () => {
    expect(parseSettings({}).lyrics.searchDirs).toEqual(DEFAULT_SETTINGS.lyrics.searchDirs)
  })
})
