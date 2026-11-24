import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { REFERENCE_LAYOUT_FLOORS, referenceLayoutFloor } from '../floors/source'

const here = dirname(fileURLToPath(import.meta.url))

function sourceOf(file: string): unknown {
  const raw = JSON.parse(readFileSync(join(here, `../../public/floors/${file}.json`), 'utf8')) as {
    meta?: { source?: unknown }
  }
  return raw.meta?.source
}

describe('蓝图来源提示', () => {
  it('只把仓库元数据明确标成无图纸复用的四层指向 F13', () => {
    expect(REFERENCE_LAYOUT_FLOORS).toEqual({ F9: 'F13', F10: 'F13', F11: 'F13', F22: 'F13' })
    const copies: string[] = []
    for (let level = 1; level <= 22; level += 1) {
      const floorId = `F${level}`
      const source = sourceOf(`F${String(level).padStart(2, '0')}`)
      const copied = typeof source === 'string' ? /^no drawing, copied from (\d+)F$/i.exec(source) : null
      if (copied) {
        copies.push(floorId)
        expect(referenceLayoutFloor(floorId), floorId).toBe(`F${copied[1]}`)
      } else {
        expect(referenceLayoutFloor(floorId), floorId).toBeNull()
      }
    }
    expect(copies).toEqual(['F9', 'F10', 'F11', 'F22'])
    expect(referenceLayoutFloor('B1')).toBeNull()
  })

  it('蓝图工具栏和读屏名称都明确说是参考布局', () => {
    const view = readFileSync(join(here, './BlueprintView.tsx'), 'utf8')
    expect(view).toMatch(/referenceLayoutFloor\(selectedFloor\)/)
    expect(view).toMatch(/参考布局（复用 \{referenceFloor\}，非本层图纸）/)
    expect(view).toMatch(/data-blueprint-reference-floor/)
    expect(view).toMatch(/aria-label=\{planLabel\}/)
  })
})
