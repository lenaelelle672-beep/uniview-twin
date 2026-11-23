import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SOUTH_LAWN, nearfieldSpurRibbons, pathOutline, southLawnOutline, southLawnRingOuter, westRoadCenterline } from './nearfieldLawn'
import { roadRibbons } from './siteGeometry'

const here = dirname(fileURLToPath(import.meta.url))

describe('南侧圆形草坪', () => {
  it('在公园绿地内，环行人行包住草芯', () => {
    const [cx, cz] = SOUTH_LAWN.center
    expect(cx).toBeCloseTo(-95.3, 0)
    expect(cz).toBeCloseTo(69.8, 0)
    expect(SOUTH_LAWN.radius).toBeCloseTo(27.6, 5)
    expect(cz + SOUTH_LAWN.radius).toBeLessThan(103)
    expect(cx + SOUTH_LAWN.radius).toBeLessThan(-60)
    const lawn = southLawnOutline()
    const ring = southLawnRingOuter()
    expect(lawn).toHaveLength(28)
    expect(ring).toHaveLength(28)
    const lawnR = lawn.map(([x, z]) => Math.hypot(x - cx, z - cz))
    const ringR = ring.map(([x, z]) => Math.hypot(x - cx, z - cz))
    lawnR.forEach((radius) => expect(radius).toBeCloseTo(SOUTH_LAWN.radius, 5))
    ringR.forEach((radius) => expect(radius).toBeCloseTo(SOUTH_LAWN.radius + SOUTH_LAWN.ringWidth, 5))
  })

  it('首帧门闩之后才动态加载，不进 hardGate', () => {
    const textures = readFileSync(join(here, 'groundTextures.ts'), 'utf8')
    const site = readFileSync(join(here, '../components/scene/Site.tsx'), 'utf8')
    expect(textures).toMatch(/await idle\(\)/)
    expect(textures.indexOf('startLoads(load)')).toBeGreaterThan(textures.indexOf('FLOOR_SHELL_AFTER_FIRST_MS'))
    expect(textures).toMatch(/startLoads\(load\)\s*await waitUntil\(\(\) => window\.__twinPrefetchAt != null\)\s*void import\('\.\/nearfieldLawn'\)/)
    expect(site).not.toMatch(/nearfieldLawn|SouthLawn|southLawnOutline/)
  })

  it('懒载辅路接通月明路与南入口', () => {
    const spurs = nearfieldSpurRibbons()
    expect(spurs).toHaveLength(2)
    expect(spurs.every((ribbon) => ribbon.halfWidth > 3)).toBe(true)
    expect(Math.max(...spurs.flatMap((ribbon) => [ribbon.a[1], ribbon.b[1]]))).toBeGreaterThan(120)
  })
  it('西侧连续弧形路两端贴住主路，且与圆形草芯分开', () => {
    const road = westRoadCenterline()
    const [north, south] = roadRibbons()
    expect(road[0]).toEqual(north.a)
    const end = road.at(-1)!
    expect(end[1]).toBeCloseTo(south.a[1], 5)
    expect(end[0]).toBeGreaterThan(south.a[0])
    expect(end[0]).toBeLessThan(south.b[0])
    const asphalt = pathOutline(road, 3.65)
    expect(asphalt).toHaveLength(2 * road.length)
    const [cx, cz] = SOUTH_LAWN.center
    expect(asphalt.every(([x, z]) => Math.hypot(x - cx, z - cz) > SOUTH_LAWN.radius + SOUTH_LAWN.ringWidth))
      .toBe(true)
  })

})
