import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  EXPLODE_ISLAND_ANCHORS,
  buildEastExplodedPlateGeometry,
  buildExplodeAlarmSpots,
  buildExplodedFloorPlateGeometry,
  buildPodiumExplodedPlateGeometry,
} from './ExplodedFloorPlates'
import { listFloorSpecs } from '../../data/floors'
import { FOG_DENSITY, FOG_VIEW_DEPTH, fogExp2Factor } from '../fog'
import {
  EXPLODED_FOG_KEEP,
  FOCUS_REACH_M,
  FOCUS_RISE_M,
  explodedFloorLift,
  explodedFocusPose,
  explodedFogDensity,
  explodedStackTop,
} from './focusPose'
import {
  TOWER_OUTLINE_BOUNDS,
  TOWER_SEAM_BACK_Z,
  TOWER_SEAM_EAST_X,
  TOWER_SEAM_SOUTH_Z,
  TOWER_SEAM_WEST_X,
} from '../shell/rings'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

describe('总览楼层爆炸内胆', () => {
  it('单层合并几何带顶点色，包围盒严格收在塔楼轮廓内，且全部工位岛避开西南竖缝凹槽', () => {
    const geometry = buildExplodedFloorPlateGeometry()
    try {
      expect(geometry.getAttribute('position').count).toBeGreaterThan(200)
      expect(geometry.getAttribute('color')).toBeDefined()
      geometry.computeBoundingBox()
      const box = geometry.boundingBox!
      expect(box.min.x).toBeGreaterThanOrEqual(TOWER_OUTLINE_BOUNDS.minX - 1e-3)
      expect(box.max.x).toBeLessThanOrEqual(TOWER_OUTLINE_BOUNDS.maxX + 1e-3)
      expect(box.min.z).toBeGreaterThanOrEqual(TOWER_OUTLINE_BOUNDS.minZ - 1e-3)
      expect(box.max.z).toBeLessThanOrEqual(TOWER_OUTLINE_BOUNDS.maxZ + 1e-3)
      expect(box.min.y).toBeGreaterThan(0)
      expect(box.max.y).toBeLessThan(3.2)

      for (const island of EXPLODE_ISLAND_ANCHORS) {
        const minX = island.x - island.w / 2
        const maxX = island.x + island.w / 2
        const maxZ = island.z + island.d / 2
        const overlapsSeamX = maxX > TOWER_SEAM_WEST_X - 0.1 && minX < TOWER_SEAM_EAST_X + 0.1
        const overlapsSeamZ = maxZ > TOWER_SEAM_BACK_Z - 0.1 && island.z - island.d / 2 < TOWER_SEAM_SOUTH_Z + 0.1
        expect(overlapsSeamX && overlapsSeamZ).toBe(false)
      }
    } finally {
      geometry.dispose()
    }
  })

  it('告警状态点随楼层告警数映射，高告警楼层点数多于普通层，0 告警层不占实例', () => {
    const spots = buildExplodeAlarmSpots([
      { id: 'F1', alarmCount: 0 },
      { id: 'F2', alarmCount: 4 },
      { id: 'F12', alarmCount: 38 },
      { id: 'F18', alarmCount: 30 },
    ])
    expect(spots.filter((s) => s.floorIndex === 1)).toHaveLength(0)
    expect(spots.filter((s) => s.floorIndex === 2).length).toBeGreaterThan(0)
    expect(spots.filter((s) => s.floorIndex === 12)).toHaveLength(6)
    expect(spots.filter((s) => s.floorIndex === 12).length).toBeGreaterThan(
      spots.filter((s) => s.floorIndex === 2).length,
    )
  })

  it('仅由 DemandLoop 在爆炸激活且晚于首屏窗口后动态加载，不污染 Scene / Tower / ExplodedLayout', () => {
    const scene = read('../../components/Scene.tsx')
    const tower = read('../../components/scene/Tower.tsx')
    const layout = read('../../components/scene/ExplodedLayout.tsx')
    const loop = read('../../components/scene/DemandLoop.tsx')
    expect(scene).not.toMatch(/ExplodedFloorPlates|explodeInterior/)
    expect(tower).not.toMatch(/ExplodedFloorPlates|explodeInterior/)
    expect(layout).not.toMatch(/ExplodedFloorPlates|explodeInterior/)
    expect(loop).toMatch(/import\('\.\.\/\.\.\/scene\/explodeInterior\/ExplodedFloorPlates'\)/)
  })

  it('东楼研发中心爆炸内胆合并为单个带顶点色几何，落在东楼平面范围内', () => {
    const east = buildEastExplodedPlateGeometry()
    try {
      expect(east.getAttribute('position').count).toBeGreaterThan(100)
      expect(east.getAttribute('color')).toBeDefined()
      east.computeBoundingBox()
      const box = east.boundingBox!
      expect(box.min.x).toBeGreaterThan(35)
      expect(box.max.x).toBeLessThan(101)
      expect(box.min.z).toBeGreaterThan(8)
      expect(box.max.z).toBeLessThan(113)
    } finally {
      east.dispose()
    }
  })

  it('弧形裙房爆炸内胆合并为单个带顶点色几何，完成三体量爆炸闭环', () => {
    const podium = buildPodiumExplodedPlateGeometry()
    try {
      expect(podium.getAttribute('position').count).toBeGreaterThan(80)
      expect(podium.getAttribute('color')).toBeDefined()
    } finally {
      podium.dispose()
    }
  })
})

describe('炸开后的选层取景', () => {
  it('注视点落在选中层炸开后的中线和塔楼平面中心，眼点在西南上方', () => {
    const pose = explodedFocusPose('F12', 1.6)!
    // F12 是第 12 层：6 + 12 × 8 = 102 m 的炸开偏移。
    const spec = listFloorSpecs().find((item) => item.id === 'F12')!
    expect(pose.target[1]).toBeCloseTo(spec.elevation + 102 + spec.height / 2, 6)
    expect(pose.target[0]).toBeCloseTo((TOWER_OUTLINE_BOUNDS.minX + TOWER_OUTLINE_BOUNDS.maxX) / 2, 6)
    expect(pose.target[2]).toBeCloseTo((TOWER_OUTLINE_BOUNDS.minZ + TOWER_OUTLINE_BOUNDS.maxZ) / 2, 6)
    expect(pose.eye[0]).toBeLessThan(pose.target[0])
    expect(pose.eye[2]).toBeGreaterThan(pose.target[2])
    expect(pose.eye[1] - pose.target[1]).toBeCloseTo(FOCUS_RISE_M, 6)
    expect(Math.hypot(pose.eye[0] - pose.target[0], pose.eye[2] - pose.target[2])).toBeCloseTo(FOCUS_REACH_M, 6)
  })

  it('B1 到 F22 都有取景，眼点在地面以上，注视点不超过整摞顶面', () => {
    const top = explodedStackTop()
    // F22 顶面 100.2 m 加 6 + 22 × 8 的偏移。
    expect(top).toBeCloseTo(282.2, 1)
    for (const spec of listFloorSpecs()) {
      const pose = explodedFocusPose(spec.id, 1.6)!
      expect(pose.eye[1]).toBeGreaterThan(40)
      expect(pose.target[1]).toBeGreaterThan(0)
      expect(pose.target[1]).toBeLessThan(top)
    }
    expect(explodedFocusPose('F99', 1.6)).toBeNull()
  })

  it('进层时镜头跟着这一层降：降的高度就是它炸开时抬的高度', () => {
    const pose = explodedFocusPose('F12', 1.6)!
    const spec = listFloorSpecs().find((item) => item.id === 'F12')!
    expect(explodedFloorLift('F12', 1)).toBeCloseTo(102, 6)
    // 降完之后注视点回到这一层原位的中线。
    expect(pose.target[1] - explodedFloorLift('F12', 1)).toBeCloseTo(spec.elevation + spec.height / 2, 6)
    expect(explodedFloorLift('F12', 0)).toBe(0)
    expect(explodedFloorLift('F12', 0.5)).toBeGreaterThan(0)
    expect(explodedFloorLift('F12', 0.5)).toBeLessThan(102)
    expect(explodedFloorLift('F12', 7)).toBeCloseTo(102, 6)
    expect(explodedFloorLift('F99', 1)).toBe(0)
    const focus = readFileSync(new URL('./ExplodedFocus.tsx', import.meta.url), 'utf8')
    expect(focus).toMatch(/state\.view === 'floor' && lift > 0/)
    expect(focus).toMatch(/shownEye\.y - lift/)
  })

  it('窄画布按比例退远，宽画布不再拉近', () => {
    const wide = explodedFocusPose('F12', 2.4)!
    const base = explodedFocusPose('F12', 1.55)!
    const narrow = explodedFocusPose('F12', 0.775)!
    const span = (pose: typeof wide) =>
      Math.hypot(pose.eye[0] - pose.target[0], pose.eye[1] - pose.target[1], pose.eye[2] - pose.target[2])
    expect(span(wide)).toBeCloseTo(span(base), 6)
    expect(span(narrow)).toBeCloseTo(span(base) * 2, 6)
    expect(narrow.target).toEqual(base.target)
  })

  it('收拢时雾是原密度，炸开后整摞取景的雾量不到两成，选层取景几乎没有雾', () => {
    expect(explodedFogDensity(FOG_DENSITY.day, 0)).toBe(FOG_DENSITY.day)
    expect(explodedFogDensity(FOG_DENSITY.day, 1)).toBeCloseTo(FOG_DENSITY.day * EXPLODED_FOG_KEEP, 12)
    expect(explodedFogDensity(FOG_DENSITY.day, 2)).toBeCloseTo(FOG_DENSITY.day * EXPLODED_FOG_KEEP, 12)
    expect(explodedFogDensity(FOG_DENSITY.day, -1)).toBe(FOG_DENSITY.day)
    const stackDepth = FOG_VIEW_DEPTH.zoomedOutTower
    expect(fogExp2Factor(FOG_DENSITY.day, stackDepth)).toBeGreaterThan(0.4)
    expect(fogExp2Factor(explodedFogDensity(FOG_DENSITY.day, 1), stackDepth)).toBeLessThan(0.2)
    const focusDepth = Math.hypot(FOCUS_REACH_M, FOCUS_RISE_M)
    expect(fogExp2Factor(explodedFogDensity(FOG_DENSITY.day, 1), focusDepth)).toBeLessThan(0.01)
  })

  it('取景只在晚挂分包里，续帧模块动态取，不改 CameraRig', () => {
    const focus = read('./ExplodedFocus.tsx')
    expect(focus).toMatch(/import\('\.\.\/stage\/cameraMotion'\)/)
    expect(focus).not.toMatch(/from '\.\.\/stage\/cameraMotion'/)
    expect(focus).toMatch(/controlstart/)
    const rig = read('../../components/scene/CameraRig.tsx')
    expect(rig).not.toMatch(/explodeInterior|ExplodedFocus|focusPose/)
    const pose = read('./focusPose.ts')
    expect(pose).not.toMatch(/from 'three'|@react-three/)
  })
})
