import { describe, expect, it } from 'vitest'
import { exportFileName, isExportExt } from '../../src/shared/export'

describe('exportFileName', () => {
  it('按本地时间拼出可排序的文件名', () => {
    const at = new Date(2026, 11, 8, 21, 5, 3)
    expect(exportFileName('png', at)).toBe('频谱条-20261208-210503.png')
    expect(exportFileName('webm', at)).toBe('频谱条-20261208-210503.webm')
  })

  it('月日时分秒补零', () => {
    const at = new Date(2026, 0, 2, 3, 4, 5)
    expect(exportFileName('png', at)).toBe('频谱条-20260102-030405.png')
  })
})

describe('isExportExt', () => {
  it('只认 png 与 webm', () => {
    expect(isExportExt('png')).toBe(true)
    expect(isExportExt('webm')).toBe(true)
    expect(isExportExt('gif')).toBe(false)
    expect(isExportExt(null)).toBe(false)
    expect(isExportExt('../evil')).toBe(false)
  })
})
