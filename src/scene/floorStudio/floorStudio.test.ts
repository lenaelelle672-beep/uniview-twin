import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCENE_BACKGROUND } from '../fog'
import {
  STUDIO_AIM_MARGIN_M,
  STUDIO_ENV_UNBOXED,
  STUDIO_FADE_MS,
  STUDIO_PALETTE,
  STUDIO_PREFERENCE_KEY,
  STUDIO_SHADOW_MARGIN_M,
  STUDIO_SHADOW_PX,
  shadowLayout,
  studioAimed,
  studioBounds,
  studioEase,
  studioEnvScale,
  studioFadeLevel,
  studioFloor,
  studioHidesName,
  studioKeyScale,
  studioMode,
} from './plan'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

const outline: Array<[number, number]> = [
  [-30, -14],
  [30, -14],
  [30, 22],
  [-30, 22],
]

describe('单层展台', () => {
  it('只管地上单层；B1、总览、蓝图和关掉开关时不上', () => {
    expect(studioFloor('floor', 'F12', null)).toBe('F12')
    expect(studioFloor('floor', 'F1', null)).toBe('F1')
    expect(studioFloor('floor', 'F22', null)).toBe('F22')
    expect(studioFloor('floor', 'B1', null)).toBeNull()
    expect(studioFloor('floor', 'F23', null)).toBeNull()
    expect(studioFloor('floor', 'F0', null)).toBeNull()
    expect(studioFloor('floor', null, null)).toBeNull()
    expect(studioFloor('building', 'F12', null)).toBeNull()
    expect(studioFloor('blueprint', 'F12', null)).toBeNull()
    expect(studioFloor('floor', 'F12', 'site')).toBeNull()
    expect(studioFloor('floor', 'F12', 'studio')).toBe('F12')
    expect(STUDIO_PREFERENCE_KEY).toBe('twinFloorStage')
  })

  it('三套配色的地平线跟清屏色是同一个十六进制', () => {
    expect(studioMode('lit', 'day')).toBe('day')
    expect(studioMode('lit', 'night')).toBe('night')
    expect(studioMode('model', 'night')).toBe('model')
    for (const mode of ['day', 'night', 'model'] as const) {
      expect(STUDIO_PALETTE[mode].horizon).toBe(SCENE_BACKGROUND[mode])
      expect(STUDIO_PALETTE[mode].lineAlpha).toBeGreaterThan(0)
      expect(STUDIO_PALETTE[mode].lineAlpha).toBeLessThan(0.6)
    }
    // 夜间主光本来就弱，不再压；白天和白模要压。
    expect(STUDIO_PALETTE.night.key).toBe(1)
    expect(STUDIO_PALETTE.day.key).toBeLessThan(0.5)
    expect(STUDIO_PALETTE.model.key).toBeLessThan(0.5)
  })

  it('出图时收起楼体、园区和远景，不收室内和它的附属', () => {
    for (const name of ['Buildings', 'TowerFins', 'TreeLod', 'FloorStencilCaps', 'CampusContextRealism']) {
      expect(studioHidesName(name)).toBe(true)
    }
    expect(studioHidesName(['Podium', 'Court', 'Detail'].join(''))).toBe(true)
    expect(studioHidesName(['Overview', 'Clouds'].join(''))).toBe(true)
    for (const name of ['FloorInterior', 'FloorStudio', 'ScreenPosters', 'CableTrays', 'RoundedCarriers', '']) {
      expect(studioHidesName(name)).toBe(false)
    }
  })

  it('外接矩形和接触阴影贴图的铺法', () => {
    const bounds = studioBounds(outline)!
    expect(bounds).toEqual({ cx: 0, cz: 4, w: 60, d: 36, reach: 30 })
    expect(studioBounds([[0, 0], [1, 1]])).toBeNull()
    expect(studioBounds([[0, 0], [1, 0], [2, 0]])).toBeNull()
    expect(studioBounds([[0, 0], [Number.NaN, 0], [2, 3]])).toBeNull()
    const layout = shadowLayout(bounds)
    expect(layout.span).toBe(60 + STUDIO_SHADOW_MARGIN_M * 2)
    expect(layout.x0).toBe(-layout.span / 2)
    expect(layout.z0).toBe(4 - layout.span / 2)
    expect(layout.scale * layout.span).toBeCloseTo(STUDIO_SHADOW_PX, 6)
    // 轮廓四角都落在贴图里，四周还留着糊开的余量。
    for (const [x, z] of outline) {
      const px = (x - layout.x0) * layout.scale
      const py = (z - layout.z0) * layout.scale
      expect(px).toBeGreaterThan(STUDIO_SHADOW_MARGIN_M * layout.scale - 1e-6)
      expect(px).toBeLessThan(STUDIO_SHADOW_PX)
      expect(py).toBeGreaterThan(0)
      expect(py).toBeLessThan(STUDIO_SHADOW_PX)
    }
  })

  it('镜头对着这一层才上台面：炸开总览的高处不算，近景工位算，平视不算', () => {
    const bounds = studioBounds(outline)!
    const elevation = 52.8
    const down = { x: 0.62, y: -0.42, z: -0.66 }
    // 炸开后 F12 在 157 m 上下。镜头还看着那儿，视线落到楼板平面时已经在楼外几百米。
    expect(studioAimed({ x: -107, y: 218, z: 124 }, down, elevation, bounds)).toBe(false)
    // 跟着楼层降了 102 m 之后，同一条视线落在楼层上。
    expect(studioAimed({ x: -107, y: 116, z: 124 }, down, elevation, bounds)).toBe(true)
    // 近景看工位。
    expect(studioAimed({ x: 12, y: 56.5, z: 9 }, { x: -0.4, y: -0.6, z: -0.69 }, elevation, bounds)).toBe(true)
    // 平视、仰视，或者人在楼板下面。
    expect(studioAimed({ x: 0, y: 60, z: 40 }, { x: 0, y: 0, z: -1 }, elevation, bounds)).toBe(false)
    expect(studioAimed({ x: 0, y: 60, z: 40 }, { x: 0, y: 0.3, z: -0.95 }, elevation, bounds)).toBe(false)
    expect(studioAimed({ x: 0, y: 40, z: 40 }, down, elevation, bounds)).toBe(false)
    // 落点刚出留边就不算。
    const edge = bounds.cx + bounds.w / 2 + STUDIO_AIM_MARGIN_M
    expect(studioAimed({ x: edge - 0.5, y: 80, z: 4 }, { x: 0, y: -1, z: 0 }, elevation, bounds)).toBe(true)
    expect(studioAimed({ x: edge + 0.5, y: 80, z: 4 }, { x: 0, y: -1, z: 0 }, elevation, bounds)).toBe(false)
  })

  it('淡入按经过的时间算，帧隔得再开也到得了 1；光跟着淡入渐变', () => {
    expect(studioFadeLevel(0)).toBe(0)
    expect(studioFadeLevel(-5)).toBe(0)
    expect(studioFadeLevel(STUDIO_FADE_MS / 2)).toBeCloseTo(0.5, 6)
    expect(studioFadeLevel(STUDIO_FADE_MS * 9)).toBe(1)
    expect(studioEase(0)).toBe(0)
    expect(studioEase(1)).toBe(1)
    expect(studioEase(0.5)).toBeGreaterThan(0.5)
    expect(studioKeyScale(0.1, 0)).toBe(1)
    expect(studioKeyScale(0.1, 1)).toBeCloseTo(0.1, 6)
    expect(studioKeyScale(1, 0.4)).toBe(1)
    // 室内盒投影接着时不动环境光；没接上（工位炸开）时压到同一个明度。
    expect(studioEnvScale(true, 1)).toBe(1)
    expect(studioEnvScale(false, 0)).toBe(1)
    expect(studioEnvScale(false, 1)).toBeCloseTo(STUDIO_ENV_UNBOXED, 6)
  })

  it('晚挂：DemandLoop 进了单层才 import，展台不进首屏包，也不碰别的门禁', () => {
    const loop = read('../../components/scene/DemandLoop.tsx')
    expect(loop).toMatch(/import\('\.\.\/\.\.\/scene\/floorStudio\/FloorStudio'\)/)
    expect(loop).not.toMatch(/from '\.\.\/\.\.\/scene\/floorStudio/)
    expect(loop).toMatch(/if \(!inside \|\| View\) return/)
    for (const eager of ['../../components/Scene.tsx', '../stage/FloorStage.tsx', '../../components/FloorList.tsx']) {
      expect(read(eager)).not.toMatch(/floorStudio/)
    }
    const plan = read('./plan.ts')
    expect(plan).not.toMatch(/from 'three'|@react-three/)
    const stage = read('./FloorStudio.tsx')
    // 庭院细部、总览云、续帧各有一道按文本查分包的门禁。
    expect(stage + plan).not.toMatch(/PodiumCourtDetail|podium-court|OverviewClouds|overview-clouds|holdDemandFrame|demandFrameMount/)
    // 出图前收起来的节点和压过的光、雾，出完图都要放回去；中途卸下也要放回去。
    expect(stage).toMatch(/\}, 0\.5\)/)
    expect(stage).toMatch(/\}, 1000\)/)
    expect(stage.match(/object\.visible = true/g)?.length).toBeGreaterThanOrEqual(2)
    expect(stage.match(/item\.object\.raycast = item\.raycast/g)?.length).toBeGreaterThanOrEqual(1)
    expect(stage).toMatch(/child\.raycast = \(\) => false/)
    expect(stage.match(/item\.light\.intensity = item\.intensity/g)?.length).toBeGreaterThanOrEqual(2)
    expect(stage.match(/\.fog\.density = /g)?.length).toBeGreaterThanOrEqual(2)
    expect(stage.match(/environmentIntensity = envKept\.current/g)?.length).toBeGreaterThanOrEqual(2)
    // 台面接住点击和悬停，不让它们穿到底下看不见的楼层上；底座不参与点选。
    for (const handler of ['onClick', 'onDoubleClick', 'onPointerOver', 'onPointerMove']) {
      expect(stage).toMatch(new RegExp(`${handler}=\\{swallow\\}`))
    }
    expect(stage.match(/raycast=\{\(\) => null\}/g)?.length).toBe(1)
  })
})
