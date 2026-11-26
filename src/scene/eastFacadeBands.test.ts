import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EAST_CANTILEVER_M } from './massing'
import { finsAlong } from './massing'
import { EAST_FACE_X, EAST_SOUTH_WALL_Z } from './shell/rings'
import { makeEastWindowHeads } from './eastWindowHeads'
import { preloadEastGrilleForQuality } from './eastGrilleAssets'
import {
  EAST_BASE_JOINT_W_M,
  EAST_BASE_PANEL_COURSE_H_M,
  EAST_BASE_PANEL_TARGET_W_M,
  eastBasePanelLayout,
  makeEastBasePanelJoints,
} from './eastBaseJoints'
import {
  EAST_FACADE_BANDS_AFTER_FIRST_MS,
  EAST_FACADE_CAP_BOTTOM_M,
  EAST_FACADE_FIN_BOTTOM_M,
  EAST_FACADE_FIN_DEPTH_M,
  EAST_COARSE_BAY_M,
  EAST_FACADE_MID_BOTTOM_M,
  EAST_FACADE_MID_TOP_M,
  EAST_GRILLE_SHEET_MAX_X,
  eastFacadeBandsChunkDue,
  eastFacadeBandsDueLatched,
  eastFacadeBandPoses,
  eastFacadeInward,
  eastFacadeLine,
} from './eastFacadeBands'

const root = dirname(fileURLToPath(import.meta.url))

function read(relative: string) {
  return readFileSync(join(root, relative), 'utf8')
}

describe('T140 东立面格栅分层', () => {
  it('中段与上段高度沿用 D076，不新编楼层平面', () => {
    expect(EAST_FACADE_MID_BOTTOM_M).toBe(19.9)
    expect(EAST_FACADE_MID_TOP_M).toBe(28.7)
    expect(EAST_FACADE_FIN_BOTTOM_M).toBe(29.1)
    expect(EAST_FACADE_CAP_BOTTOM_M).toBe(45.2)
    expect(EAST_FACADE_MID_TOP_M).toBeLessThan(EAST_FACADE_FIN_BOTTOM_M)
  })

  it('低模只补 38 个半跨中心，高模直接使用原生 76 跨格栅', () => {
    const fins = finsAlong(eastFacadeLine(), EAST_COARSE_BAY_M, eastFacadeInward(), EAST_FACADE_FIN_DEPTH_M * 0.45)
    expect(fins).toHaveLength(38)
    fins.forEach((fin, i) => expect(fin.z).toBeCloseTo(EAST_SOUTH_WALL_Z - (i + 0.5) * EAST_COARSE_BAY_M, 5))
    expect(fins.every((fin) => fin.x > EAST_FACE_X)).toBe(true)
    const finsSrc = read('../components/scene/EastUpperGrilleFins.tsx')
    expect(finsSrc).toMatch(/import \{ FinRow \} from '\.\/Fins'/)
    expect(finsSrc).toMatch(/spacing=\{EAST_COARSE_BAY_M\}/)
    expect(finsSrc).toMatch(/EAST_FACADE_FIN_BOTTOM_M/)
    expect(finsSrc).not.toMatch(/three-fenestra/)
    const mount = read('../components/scene/EastGrille.tsx')
    expect(mount).not.toMatch(/from '\.\/Fins'/)
    expect(mount).not.toMatch(/function EastUpperGrilleFins/)
    expect(mount).not.toMatch(/from '\.\/EastUpperGrilleFins'/)
    expect(mount).not.toMatch(/three-fenestra/)
  })

  it('三排窗横档朝向街道，按三跨重复并处在相应玻璃面与格栅之间', () => {
    const geometry = makeEastWindowHeads()
    const positions = geometry.getAttribute('position')
    const poses = eastFacadeBandPoses()
    const middleY = poses.mid.position[1]
    const upperYs = [0.32, 0.62].map(fraction => EAST_FACADE_FIN_BOTTOM_M + poses.upper.size[1] * fraction)
    // 第三跨起，每三跨一组；中段占整跨，两排上窗各占半跨。
    const centers = []
    for (let i = 24; i < positions.count; i += 24) {
      const xs = [], ys = [], zs = []
      for (let j = i; j < i + 24; j++) {
        xs.push(positions.getX(j))
        ys.push(positions.getY(j))
        zs.push(positions.getZ(j))
      }
      const y = (Math.min(...ys) + Math.max(...ys)) / 2
      const pose = y < EAST_FACADE_FIN_BOTTOM_M ? poses.mid : poses.upper
      expect(Math.min(...xs)).toBeGreaterThan(pose.position[0] + pose.size[0] / 2)
      expect(Math.max(...xs)).toBeLessThan(EAST_FACE_X)
      centers.push([y, (Math.min(...zs) + Math.max(...zs)) / 2])
    }
    expect(centers).toHaveLength(36)
    centers.forEach(([y, z], i) => {
      const row = i % 3
      expect(y).toBeCloseTo([middleY, ...upperYs][row], 4)
      const bay = 2 + 3 * Math.floor(i / 3)
      expect(z).toBeCloseTo(EAST_SOUTH_WALL_Z - (bay + (row ? 0.25 : 0.5)) * EAST_COARSE_BAY_M, 4)
    })
    geometry.dispose()
  })

  it('密肋在 __twinReady + 首帧 + 2600ms 之后才挂，不进 hardGate', () => {
    expect(EAST_FACADE_BANDS_AFTER_FIRST_MS).toBe(2600)
    expect(eastFacadeBandsChunkDue(undefined, 2600)).toBe(false)
    expect(eastFacadeBandsDueLatched(false, false, 0, 2600)).toBe(false)
    expect(eastFacadeBandsDueLatched(false, true, 0, 2599)).toBe(false)
    expect(eastFacadeBandsDueLatched(false, true, 0, 2600)).toBe(true)
    expect(eastFacadeBandsDueLatched(true, false, undefined, 0)).toBe(true)
    const mount = read('../components/scene/EastGrille.tsx')
    expect(mount).toMatch(/eastFacadeBandsDueLatched/)
    expect(mount).toMatch(/__twinReady === true/)
    expect(mount).toMatch(/__twinFirstFrameAt/)
    expect(mount).toMatch(/due && window\.__twinPrefetchAt != null/)
    expect(mount).not.toMatch(/from ['\"][^'\"]*prefetchLazyChunks/)
    expect(mount).toMatch(/import\('\.\/EastUpperGrilleFins'\)/)
    expect(mount).not.toMatch(/const \w+ = import\('\.\/EastUpperGrilleFins'\)/)
    expect(mount).not.toMatch(/from '@react-three\/drei'/)
    const east = read('../components/scene/EastBlock.tsx')
    expect(east).not.toMatch(/EastUpperGrilleFins/)
    expect(east).toMatch(/const eastGrilleImport = import\('\.\/EastGrille'\)/)
  })

  it('lo 预加载策略与 T136 一致：三档首次只预取 lo，性能档不预取 hi', () => {
    const assets = read('./eastGrilleAssets.ts')
    expect(assets).toMatch(/useLoader\.preload\(GLTFLoader, EAST_GRILLE_LO/)
    expect(assets).toMatch(/if \(quality === 'perf'\) return/)
    expect(assets).toMatch(/export function preloadEastGrilleHi/)
    const preload = preloadEastGrilleForQuality.toString()
    expect(preload).toMatch(/EAST_GRILLE_LO/)
    expect(preload).not.toMatch(/EAST_GRILLE_HI/)
    const grille = read('../components/scene/EastGrille.tsx')
    expect(grille).toMatch(/preloadEastGrilleHi\(\)/)
    expect(grille).toMatch(/coarse = quality === 'perf' \|\| !hiReady/)
    expect(grille).toMatch(/url=\{coarse \? EAST_GRILLE_LO : EAST_GRILLE_HI\}/)
    expect(grille).toMatch(/<LateEastUpperGrilleFins coarse=\{coarse\}/)
  })

  it('后衬玻璃分层：中段更退、上段贴皮，石材基座与悬挑常数保持不变', () => {
    const poses = eastFacadeBandPoses()
    expect(poses.mid.size[1]).toBeCloseTo(EAST_FACADE_MID_TOP_M - EAST_FACADE_MID_BOTTOM_M, 5)
    expect(poses.upper.size[1]).toBeCloseTo(EAST_FACADE_CAP_BOTTOM_M - EAST_FACADE_FIN_BOTTOM_M, 5)
    expect(poses.mid.position[0]).toBeLessThan(poses.upper.position[0])
    expect(poses.beam.size[1]).toBeCloseTo(0.4, 5)
    expect(poses.sill.size[1]).toBeCloseTo(0.3, 5)
    expect(EAST_CANTILEVER_M).toBe(4)
    expect(EAST_GRILLE_SHEET_MAX_X).toBeCloseTo(EAST_FACE_X + 0.08, 5)
    const east = read('../components/scene/EastBlock.tsx')
    expect(east).toMatch(/EastFacadeGlass/)
    expect(east).toMatch(/EastFacadeBandFrames/)
    expect(east).toMatch(/eastFacadeGlassMaterial/)
    expect(east).toMatch(/model \? solidMaterial : stoneMaterial/)
    expect(east).toMatch(/!model && <EastGrille/)
    expect(east).not.toMatch(/EAST_CANTILEVER_M\s*=/)
    expect(east).not.toMatch(/three-fenestra/)
    expect(east).not.toMatch(/transmission|SSGI|pathtracer|MeshReflector/)
  })

  it('格栅材质丢掉贴墙薄片，给中段让出更透的后衬', () => {
    const mount = read('../components/scene/EastGrille.tsx')
    expect(mount).toMatch(/installSheetDiscard/)
    expect(mount).toMatch(/vTwinPos\.x </)
    expect(mount).toMatch(/discard;/)
    expect(mount).toMatch(/twin-east-grille-t140-sheet/)
  })

  it('东立面下层南段按实拍 16 补大板接缝，仍跟上段密肋一起晚载', () => {
    const layout = eastBasePanelLayout()
    const lower = eastFacadeInward()
    expect(layout.faceX).toBeGreaterThan(lower[0])
    expect(layout.northZ).toBeGreaterThan(69)
    expect(layout.southZ).toBeLessThan(112)
    expect(layout.topY).toBeLessThan(19.6)
    expect(layout.columns).toBeGreaterThanOrEqual(7)
    expect(layout.columns).toBeLessThanOrEqual(10)
    expect(layout.rows).toBe(6)
    expect(EAST_BASE_PANEL_TARGET_W_M).toBeGreaterThan(4)
    expect(EAST_BASE_PANEL_COURSE_H_M).toBeGreaterThan(2.8)
    expect(EAST_BASE_JOINT_W_M).toBeLessThan(0.08)

    const geometry = makeEastBasePanelJoints(layout)
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox
    expect(bounds).not.toBeNull()
    if (bounds) {
      expect(bounds.min.x).toBeGreaterThan(layout.faceX)
      expect(bounds.max.x - bounds.min.x).toBeLessThan(0.05)
      expect(bounds.min.z).toBeCloseTo(layout.northZ, 2)
      expect(bounds.max.z).toBeCloseTo(layout.southZ, 2)
      expect(bounds.min.y).toBeCloseTo(layout.bottomY, 2)
      expect(bounds.max.y).toBeCloseTo(layout.topY, 2)
    }
    geometry.dispose()

    const fins = read('../components/scene/EastUpperGrilleFins.tsx')
    expect(fins).toMatch(/makeEastBasePanelJoints/)
    expect(fins).toMatch(/name="EastBaseStoneJoints"/)
    expect(fins).toMatch(/material=\{baseMaterial\}/)
    const east = read('../components/scene/EastBlock.tsx')
    expect(east).not.toMatch(/eastBaseJoints|EastBaseStoneJoints/)
  })
})
