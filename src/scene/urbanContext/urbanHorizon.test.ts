import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CAMERA_POSES } from '../cameras'
import {
  URBAN_CONTEXT_BLOCKS,
  buildNightArcadeGlowGeometry,
  buildStreetMarkingsGeometry,
  buildTowerRoofMechanicalGeometry,
  buildUrbanHorizonGeometry,
} from './UrbanHorizon'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

describe('远景园区天际线体块', () => {
  it('全部周边体块落在近场红线外（半径 ≥ 260m）且不遮挡任一固定机位', () => {
    const geometry = buildUrbanHorizonGeometry()
    try {
      expect(geometry.getAttribute('position').count).toBeGreaterThan(400)
      expect(geometry.getAttribute('color')).toBeDefined()
      for (const block of URBAN_CONTEXT_BLOCKS) {
        const radius = Math.hypot(block.x, block.z)
        expect(radius).toBeGreaterThanOrEqual(260)
        for (const pose of Object.values(CAMERA_POSES)) {
          const [cx, , cz] = pose.position
          const distToCam = Math.hypot(block.x - cx, block.z - cz)
          expect(distToCam).toBeGreaterThan(Math.hypot(block.w, block.d) * 0.75 + 25)
        }
      }
    } finally {
      geometry.dispose()
    }
  })

  it('只在 DemandLoop 首帧窗口后按需动态引入，不进 Scene / Site 首屏图', () => {
    const scene = read('../../components/Scene.tsx')
    const site = read('../../components/scene/Site.tsx')
    const loop = read('../../components/scene/DemandLoop.tsx')
    expect(scene).not.toMatch(/UrbanHorizon|urbanContext/)
    expect(site).not.toMatch(/UrbanHorizon|urbanContext/)
    expect(loop).toMatch(/import\('\.\.\/\.\.\/scene\/urbanContext\/UrbanHorizon'\)/)
  })

  it('市政道路交通标线、22F 屋面设备机组与弧廊夜景光带各自合并为单次绘制几何', () => {
    const markings = buildStreetMarkingsGeometry()
    const roofMech = buildTowerRoofMechanicalGeometry()
    const glow = buildNightArcadeGlowGeometry()
    try {
      expect(markings.getAttribute('position').count).toBeGreaterThan(300)
      expect(markings.getAttribute('color')).toBeDefined()
      expect(roofMech.getAttribute('position').count).toBeGreaterThan(100)
      expect(glow.getAttribute('position').count).toBeGreaterThan(40)
    } finally {
      markings.dispose()
      roofMech.dispose()
      glow.dispose()
    }
  })
})
