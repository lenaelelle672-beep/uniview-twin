import { describe, expect, it } from 'vitest'
import { ancestorVisible } from './floorPick'

function chain(flags: boolean[]) {
  let parent: { visible: boolean; parent: typeof parent } | null = null
  for (const visible of [...flags].reverse()) {
    parent = { visible, parent }
  }
  return parent
}

describe('隐藏楼层不接点击', () => {
  it('父级隐藏就算子网格自己还开着', () => {
    expect(ancestorVisible(chain([true, false, true]))).toBe(false)
    expect(ancestorVisible(chain([true, true]))).toBe(true)
    expect(ancestorVisible(null)).toBe(false)
  })
})
