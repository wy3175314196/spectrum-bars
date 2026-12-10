import { describe, expect, it } from 'vitest'
import {
  clampStops,
  gradientCss,
  hslToHex,
  insertedColor,
  insertionIndex,
  insertStop,
  isValidHex,
  moveStop,
  normalizeHex,
  randomHarmony,
  removeStop,
  reverseStops
} from '../../src/renderer/ui/GradientEditor'

describe('isValidHex', () => {
  it('接受 #rrggbb', () => {
    expect(isValidHex('#2f6bff')).toBe(true)
    expect(isValidHex('#FFFFFF')).toBe(true)
  })

  it('拒绝位数不对或混入其它字符的值', () => {
    expect(isValidHex('#fff')).toBe(false)
    expect(isValidHex('2f6bff')).toBe(false)
    expect(isValidHex('#2f6bff0')).toBe(false)
    expect(isValidHex('#zzzzzz')).toBe(false)
    expect(isValidHex('')).toBe(false)
  })
})

describe('normalizeHex', () => {
  it('补上 # 并转成小写', () => {
    expect(normalizeHex('2F6BFF')).toBe('#2f6bff')
    expect(normalizeHex('#2F6BFF')).toBe('#2f6bff')
    expect(normalizeHex('  #2f6bff  ')).toBe('#2f6bff')
  })

  it('位数不对返回 null，调用方据此忽略这次输入', () => {
    expect(normalizeHex('#fff')).toBe(null)
    expect(normalizeHex('nope')).toBe(null)
    expect(normalizeHex('')).toBe(null)
  })
})

describe('reverseStops', () => {
  it('反转顺序且不动原数组', () => {
    const stops = ['#111111', '#222222', '#333333']
    expect(reverseStops(stops)).toEqual(['#333333', '#222222', '#111111'])
    expect(stops).toEqual(['#111111', '#222222', '#333333'])
  })

  it('空数组也安全', () => {
    expect(reverseStops([])).toEqual([])
  })
})

describe('clampStops', () => {
  it('丢掉非法颜色', () => {
    expect(clampStops(['#111111', 'nope', '#222222'])).toEqual(['#111111', '#222222'])
  })

  it('数量不足时补齐到下限', () => {
    expect(clampStops(['#111111'])).toEqual(['#111111', '#111111'])
  })

  it('数量超上限时截断', () => {
    const many = Array.from({ length: 12 }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`)
    expect(clampStops(many)).toHaveLength(8)
  })

  it('空输入兜底成两个白色', () => {
    expect(clampStops([])).toEqual(['#ffffff', '#ffffff'])
  })
})

describe('randomHarmony', () => {
  it('数量落在合法区间内', () => {
    expect(randomHarmony(1)).toHaveLength(2)
    expect(randomHarmony(5)).toHaveLength(5)
    expect(randomHarmony(20)).toHaveLength(8)
  })

  it('每一项都是合法 #rrggbb', () => {
    for (const color of randomHarmony(6)) {
      expect(isValidHex(color)).toBe(true)
    }
  })

  it('给了基准色相就完全确定', () => {
    expect(randomHarmony(5, 210)).toEqual(randomHarmony(5, 210))
  })
})

describe('hslToHex', () => {
  it('基本色相', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000')
    expect(hslToHex(120, 100, 50)).toBe('#00ff00')
    expect(hslToHex(240, 100, 50)).toBe('#0000ff')
  })

  it('灰阶', () => {
    expect(hslToHex(0, 0, 100)).toBe('#ffffff')
    expect(hslToHex(0, 0, 0)).toBe('#000000')
  })

  it('色相越界也能归一化', () => {
    expect(hslToHex(360, 100, 50)).toBe('#ff0000')
    expect(hslToHex(-120, 100, 50)).toBe('#0000ff')
  })
})

describe('insertStop / removeStop / moveStop', () => {
  it('插入到指定位置', () => {
    expect(insertStop(['#111111', '#333333'], 1, '#222222')).toEqual(['#111111', '#222222', '#333333'])
  })

  it('下标越界时插到两端', () => {
    expect(insertStop(['#111111'], -5, '#222222')).toEqual(['#222222', '#111111'])
    expect(insertStop(['#111111'], 9, '#222222')).toEqual(['#111111', '#222222'])
  })

  it('删除指定位置', () => {
    expect(removeStop(['#111111', '#222222', '#333333'], 1)).toEqual(['#111111', '#333333'])
  })

  it('移动色标位置', () => {
    expect(moveStop(['#111111', '#222222', '#333333'], 0, 2)).toEqual(['#222222', '#333333', '#111111'])
    expect(moveStop(['#111111', '#222222'], 1, 0)).toEqual(['#222222', '#111111'])
  })

  it('越界的移动原样返回', () => {
    expect(moveStop(['#111111'], 5, 0)).toEqual(['#111111'])
  })
})

describe('insertionIndex / insertedColor', () => {
  it('点两端插到最外侧', () => {
    expect(insertionIndex(3, 0)).toBe(0)
    expect(insertionIndex(3, 1)).toBe(3)
  })

  it('点中间落在两个色标之间', () => {
    expect(insertionIndex(3, 0.25)).toBe(1)
    expect(insertionIndex(3, 0.75)).toBe(2)
  })

  it('新色标取两侧颜色的插值', () => {
    expect(insertedColor(['#000000', '#ffffff'], 0.5)).toBe('#808080')
  })

  it('插出来的颜色也是合法的', () => {
    expect(isValidHex(insertedColor(['#2f6bff', '#22e0c0'], 0.4))).toBe(true)
  })
})

describe('gradientCss', () => {
  it('拼出横向渐变', () => {
    expect(gradientCss(['#111111', '#222222'])).toBe('linear-gradient(90deg, #111111, #222222)')
  })

  it('空数组兜底', () => {
    expect(gradientCss([])).toBe('linear-gradient(90deg, #ffffff)')
  })
})
