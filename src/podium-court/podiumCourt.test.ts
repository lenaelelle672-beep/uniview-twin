import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, Raycaster, Vector3 } from 'three'
import { ARC_CENTER_PAGE, PLAZA_INNER_M, PLAZA_OUTER_M } from '../scene/plan'
import { pageToWorld } from '../scene/scale'
import { composeOverlay } from '../grid/mount'
import { EAST_ROOF_SLAB_M } from '../data/levels'
import { courtyardHole, EAST_ROOF_M, PODIUM_HEIGHT_M } from '../scene/massing'
import { COURT_DEPTH_M } from '../scene/siteGeometry'
import { PODIUM_COURT_SOURCE_BLOCK, stripPodiumCourtSource } from '../../scripts/podiumCourtPlugin'
import { treeKindFromVertexCount } from './PodiumCourtDetail'
import {
  makeRoofServices,
  makeCourtLandscape,
  type MeshArrays,
  makeEastRoofGrassMesh,
  makePodiumRoofGrassMesh,
  makeRoofGrassMesh,
  meshBounds,
  meshVertexCount,
} from './geometry'
import {
  COURT_CURB_HEIGHT_M,
  COURT_CURB_Y_M,
  COURT_STAIR_SECTORS,
  COURT_TERRACE_COUNT,
  RISERS_PER_FLIGHT,
  COURT_STEP_TOP_Y_M,
  EAVE_BELOW_ROOF_M,
  EAVE_HEIGHT_M,
  EAVE_OUTSET_M,
  PODIUM_COURT_AFTER_FIRST_MS,
  ROOF_GRASS_THICKNESS_M,
  eaveBottomY,
  eaveTopY,
  finTopY,
  podiumCourtChunkDue,
  podiumCourtDueLatched,
} from './plan'

function read(path: string) {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

describe('T134 裙房檐口、屋顶绿化和下沉庭院', () => {
  it('复用已有 5.5 m 盆，不另挖一盆，FinRow 仍沿弧挂在上段', () => {
    expect(COURT_DEPTH_M).toBe(5.5)
    const podium = read('../components/scene/Podium.tsx')
    expect(podium).toMatch(/function makeBasin\(/)
    expect(podium.match(/makeBasin\(/g)?.length).toBe(2)
    expect(podium).toMatch(/-COURT_DEPTH_M/)
    expect(podium).toContain("../../scene/siteGeometry")
    expect(podium).toContain("name=\"CourtyardWall\"")
    expect(podium).toMatch(/<FinRow[\s\S]*points=\{arc\}/)
    expect(podium).toContain('spacing={PODIUM_ARC_FIN_SPACING_M}')
    expect(podium).toContain('outwardFrom={focus}')
    expect(podium).toContain('y={arcadeTop + upperHeight / 2}')
    expect(podium).toContain('height={upperHeight * 0.92}')
    expect(podium).not.toMatch(/podium-court/)
    expect(podium).not.toMatch(/useLoader\.preload/)
    expect(podium).not.toMatch(/MeshReflector|transmission|SSGI|pathtracer/)
  })

  it('加宽已有 eaveMaterial 带，压住翅片顶并高出屋面', () => {
    const podium = read('../components/scene/Podium.tsx')
    expect(EAVE_OUTSET_M).toBe(1)
    expect(EAVE_HEIGHT_M).toBe(1.5)
    expect(EAVE_BELOW_ROOF_M).toBe(1)
    expect(EAVE_OUTSET_M).toBeGreaterThan(0.16)
    expect(EAVE_HEIGHT_M).toBeGreaterThan(0.42)
    expect(podium).toMatch(/outset\(outline, 1, focus\), 1\.5/)
    expect(podium).toMatch(/name="PodiumEave"/)
    expect(podium).toMatch(/material=\{model \? solidMaterial : eaveMaterial\}/)
    expect(podium).toMatch(/position=\{\[0, PODIUM_HEIGHT_M - 1, 0\]\}/)
    expect(eaveBottomY(PODIUM_HEIGHT_M)).toBeLessThan(finTopY(PODIUM_HEIGHT_M))
    expect(eaveTopY(PODIUM_HEIGHT_M)).toBeGreaterThan(PODIUM_HEIGHT_M)
    expect(eaveTopY(PODIUM_HEIGHT_M) - PODIUM_HEIGHT_M).toBeCloseTo(0.5, 5)
  })

  it('屋顶草复用 T100 草地材质尺寸，铺在裙房屋面内收一圈', () => {
    const roof = makePodiumRoofGrassMesh()
    const box = meshBounds(roof)
    expect(meshVertexCount(roof)).toBeGreaterThan(20)
    expect(box.minY).toBeCloseTo(eaveTopY(PODIUM_HEIGHT_M), 4)
    expect(box.maxY).toBeCloseTo(eaveTopY(PODIUM_HEIGHT_M) + ROOF_GRASS_THICKNESS_M, 4)
    expect(ROOF_GRASS_THICKNESS_M).toBeGreaterThan(0.1)
    expect(ROOF_GRASS_THICKNESS_M).toBeLessThanOrEqual(0.18)
    const outline = read('../components/scene/Podium.tsx')
    expect(outline).not.toMatch(/grassMaterial/)
    const detail = read('./PodiumCourtDetail.tsx')
    expect(detail).toMatch(/getObjectByName\('Park'\)/)
    expect(detail).toMatch(/name="PodiumRoofGrass"/)
    expect(detail).not.toMatch(/useLoader\.preload/)
    expect(detail).not.toMatch(/from ['"]\.\.\/scene\/materials['"]/)
  })

  it('两端的楼梯从公园地面经五段踏步降到 B1，每个中间平台足够落脚', () => {
    const { curb, treads, risers, plants } = makeCourtLandscape()
    expect(courtyardHole().length).toBeGreaterThan(10)
    const curbBox = meshBounds(curb)
    expect(curbBox.minY).toBeCloseTo(COURT_CURB_Y_M, 3)
    expect(curbBox.maxY).toBeCloseTo(COURT_CURB_Y_M + COURT_CURB_HEIGHT_M, 3)
    expect(meshBounds(risers).minY).toBeLessThanOrEqual(-COURT_DEPTH_M)
    const [cx, cz] = pageToWorld(...ARC_CENTER_PAGE)
    const ray = new Raycaster()
    function asMesh(arrays: MeshArrays) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(arrays.positions, 3))
      geometry.setIndex(arrays.indices)
      return new Mesh(geometry)
    }
    const path = asMesh(treads)
    const obstacles = [asMesh(plants), asMesh(curb)]
    for (const [start, stop] of COURT_STAIR_SECTORS) {
      const angle = (start + stop) / 2 * Math.PI / 180
      const heights: number[] = []
      const lengths: number[] = []
      for (let radius = PLAZA_INNER_M + 0.06; radius < PLAZA_OUTER_M - 0.45; radius += 0.05) {
        ray.set(new Vector3(cx + radius * Math.cos(angle), 2, cz + radius * Math.sin(angle)), new Vector3(0, -1, 0))
        const hit = ray.intersectObject(path)[0]
        expect(hit).toBeDefined()
        expect(ray.intersectObjects(obstacles)).toHaveLength(0)
        const height = hit.point.y
        if (!heights.length || Math.abs(height - heights[heights.length - 1]) > 0.002) {
          heights.push(height)
          lengths.push(0)
        }
        lengths[lengths.length - 1] += 0.05
      }
      expect(heights).toHaveLength(1 + COURT_TERRACE_COUNT * RISERS_PER_FLIGHT)
      expect(heights[0]).toBeCloseTo(COURT_STEP_TOP_Y_M, 2)
      expect(heights.at(-1)).toBeCloseTo(-COURT_DEPTH_M, 1)
      for (let i = 1; i < heights.length; i++) {
        expect(heights[i - 1] - heights[i]).toBeGreaterThan(0.13)
        expect(heights[i - 1] - heights[i]).toBeLessThan(0.18)
        expect(lengths[i]).toBeGreaterThan(i % RISERS_PER_FLIGHT === 0 ? 1 : 0.29)
      }
    }
  })

  it('设备基座和通风设备落在屋面上，种植带顶面从鸟瞰可见', () => {
    const { pads, housings, vents, parapet } = makeRoofServices()
    expect(meshBounds(pads).minY).toBeCloseTo(EAST_ROOF_SLAB_M, 5)
    const equipmentPadTop = Math.max(...pads.positions.filter((_, i) =>
      i % 3 === 1 && pads.positions[i - 1] >= 78,
    ))
    expect(meshBounds(housings).minY).toBeCloseTo(equipmentPadTop, 5)
    expect(meshBounds(parapet).maxY).toBe(EAST_ROOF_M)
    expect(meshBounds(vents).minY).toBeGreaterThan(meshBounds(housings).minY)
    expect(meshBounds(vents).maxY - meshBounds(housings).maxY).toBeCloseTo(0.12, 5)
    for (const mesh of [makePodiumRoofGrassMesh(), makeEastRoofGrassMesh(), pads, housings, vents]) {
      const top = meshBounds(mesh).maxY
      const topNormals = mesh.indices.filter(i => mesh.positions[i * 3 + 1] === top && mesh.normals[i * 3 + 1] !== 0)
      expect(topNormals.length).toBeGreaterThan(0)
      expect(topNormals.every(i => mesh.normals[i * 3 + 1] > 0.99)).toBe(true)
    }
  })

  it('东楼内弧的浅色屋面能从上方看到，中央略拱起，两端收窄', () => {
    const parts = makeRoofServices()
    const surface = new BufferGeometry()
    surface.setAttribute('position', new Float32BufferAttribute(parts.housings.positions, 3))
    surface.setIndex(parts.housings.indices)
    const mesh = new Mesh(surface)
    const heightAt = (x: number, z: number) =>
      new Raycaster(new Vector3(x, 100, z), new Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point.y
    const center = heightAt(64, 49)
    expect(center).toBeGreaterThan(EAST_ROOF_SLAB_M)
    expect(heightAt(57.5, 49)).toBeLessThan(center!)
    expect(heightAt(68, 36)).toBeUndefined()
    expect(heightAt(68, 63)).toBeUndefined()
    surface.dispose()
  })

  it('细部几何在首帧 +2600ms 之后才挂，不进 hardGate', () => {
    expect(PODIUM_COURT_AFTER_FIRST_MS).toBe(2600)
    expect(podiumCourtChunkDue(undefined, 4000)).toBe(false)
    expect(podiumCourtChunkDue(1000, 3599)).toBe(false)
    expect(podiumCourtChunkDue(1000, 3600)).toBe(true)
    expect(podiumCourtDueLatched(true, undefined, 0)).toBe(true)
    const dock = read('../viewmarks/dock.tsx')
    const vite = read('../../vite.config.ts')
    const plugin = read('../../scripts/podiumCourtPlugin.ts')
    const podium = read('../components/scene/Podium.tsx')
    const scene = read('../components/Scene.tsx')
    const fx = read('../components/scene/postfx/balancedFx.tsx')
    const loop = read('../components/scene/DemandLoop.tsx')
    expect(dock).toContain(PODIUM_COURT_SOURCE_BLOCK)
    expect(dock).toMatch(/from '\.\/ViewmarkDock'\n\n\/\/ T134：/)
    expect(stripPodiumCourtSource(dock)).toMatch(/from '\.\/ViewmarkDock'\n\n+\/\/ T046：/)
    expect(stripPodiumCourtSource(dock)).not.toMatch(/podium-court|mountPodiumCourt/)
    expect(() => stripPodiumCourtSource('const dock = 1')).toThrow(/T134/)
    expect(plugin).toMatch(/name: 'podium-court-after-hash'/)
    expect(plugin).toMatch(/export function useLoader/)
    expect(plugin).toMatch(/discoverCourtLoaders/)
    expect(plugin).toMatch(/meshoptDecoder/)
    expect(plugin).toMatch(/Promise\.resolve\(ready\)/)
    expect(plugin).toMatch(/court-shim/)
    expect(vite).toMatch(/podiumCourtAfterHash\(\)/)
    expect(vite).toMatch(/cubeProbeAfterHash\(\),\n    podiumCourtAfterHash\(\),\n    isolateTransformControlsLeaves\(\),/)
    expect(podium).not.toMatch(/podium-court|mountPodiumCourt|PodiumCourtDetail/)
    expect(scene).not.toMatch(/podium-court|mountPodiumCourt|PodiumCourtDetail/)
    expect(fx).not.toMatch(/podium-court|mountPodiumCourt|PodiumCourtDetail/)
    expect(loop).not.toMatch(/podium-court|mountPodiumCourt|PodiumCourtDetail/)
  })

  it('格网槽在探针之后挂庭院细部，不挤掉既有叠加', () => {
    const grid = read('../grid/mount.ts')
    expect(grid).toMatch(/__twinPodiumCourtNode/)
    expect(composeOverlay.length).toBe(3)
    expect(
      composeOverlay(
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        'court',
      ),
    ).toBe('court')
    expect(
      composeOverlay(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, 'probe'),
    ).toBe('probe')
  })

  it('不重开 T100、不加屋顶瓦、不把近场路网和南侧圆形大草坪做进本刀', () => {
    const detail = read('./PodiumCourtDetail.tsx')
    const geometry = read('./geometry.ts')
    const plan = read('./plan.ts')
    const site = read('../components/scene/Site.tsx')
    expect(detail).not.toMatch(/roof.?tile|瓦|MeshReflector|transmission/i)
    expect(geometry).not.toMatch(/roadRibbons|zebraStripes|circular lawn|南侧圆形/)
    expect(plan).toMatch(/不铺近场路网和南侧圆形大草坪（T138）/)
    expect(site).not.toMatch(/podium-court/)
  })
})

describe('T142 扩大屋顶绿化与庭院种植层次', () => {
  it('东楼屋顶草在屋面板标高，覆盖明显大于只铺裙房的旧网格', () => {
    const podium = makePodiumRoofGrassMesh()
    const east = makeEastRoofGrassMesh()
    const roof = makeRoofGrassMesh()
    const podiumBox = meshBounds(podium)
    const eastBox = meshBounds(east)
    const roofBox = meshBounds(roof)
    expect(podiumBox.minY).toBeCloseTo(eaveTopY(PODIUM_HEIGHT_M), 4)
    expect(podiumBox.maxY).toBeCloseTo(eaveTopY(PODIUM_HEIGHT_M) + ROOF_GRASS_THICKNESS_M, 4)
    expect(eastBox.minY).toBeCloseTo(EAST_ROOF_SLAB_M, 4)
    expect(eastBox.maxY).toBeCloseTo(EAST_ROOF_SLAB_M + ROOF_GRASS_THICKNESS_M, 4)
    expect(EAST_ROOF_M).toBeCloseTo(45.3, 5)
    expect(roofBox.minY).toBeCloseTo(eaveTopY(PODIUM_HEIGHT_M), 4)
    expect(roofBox.maxY).toBeCloseTo(EAST_ROOF_SLAB_M + ROOF_GRASS_THICKNESS_M, 4)
    expect(meshVertexCount(roof)).toBeGreaterThan(meshVertexCount(podium))
    expect(meshVertexCount(roof)).toBe(meshVertexCount(podium) + meshVertexCount(east))
    expect(roofBox.maxX).toBeGreaterThan(podiumBox.maxX + 10)
    expect(roofBox.maxX).toBeGreaterThan(80)
    const geometry = read('./geometry.ts')
    expect(geometry).toMatch(/eastUpperOutline/)
    expect(geometry).toMatch(/EAST_ROOF_M/)
    expect(geometry).toMatch(/from ['"]\.\.\/scene\/massing['"]/)
    const detail = read('./PodiumCourtDetail.tsx')
    expect(detail).toMatch(/name="EastRoofGrass"/)
    expect(detail).toMatch(/name="PodiumRoofGrass"/)
  })

  it('五级花池留出两条通行带，矮灌木和小乔木扎在对应的花池土面上', () => {
    const { plants, shrubs } = makeCourtLandscape()
    expect(meshVertexCount(plants)).toBeGreaterThan(100)
    const elevations = new Set(shrubs.map(item => item.y))
    expect(elevations.size).toBe(COURT_TERRACE_COUNT)
    expect(shrubs.length).toBeGreaterThan(10)
    expect(shrubs.length).toBeLessThan(140)
    expect(shrubs.some(p => p.asset === 'hi' && p.scale > 0.45)).toBe(true)
    expect(shrubs.some(p => p.asset === 'lo' && p.scale < 0.4)).toBe(true)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(plants.positions, 3))
    geometry.setIndex(plants.indices)
    const soil = new Mesh(geometry)
    const [cx, cz] = pageToWorld(...ARC_CENTER_PAGE)
    for (const item of shrubs) {
      const angle = Math.atan2(item.z - cz, item.x - cx) * 180 / Math.PI
      expect(COURT_STAIR_SECTORS.some(([lo, hi]) => angle >= lo && angle <= hi)).toBe(false)
      const ray = new Raycaster(new Vector3(item.x, 1, item.z), new Vector3(0, -1, 0))
      expect(ray.intersectObject(soil)[0].point.y).toBeCloseTo(item.y, 5)
    }
    const detail = read('./PodiumCourtDetail.tsx')
    expect(detail).toMatch(/name="CourtyardPlanting"/)
    expect(detail).toMatch(/name="CourtyardShrubs"/)
    expect(detail).toMatch(/street-tree-lo\.glb/)
    expect(detail).toMatch(/street-tree-hi\.glb/)
    expect(detail).toMatch(/GLTFLoader/)
    expect(detail).toMatch(/useLoader/)
    expect(detail).toMatch(/installMeshopt/)
    expect(detail).toMatch(/instancedMesh/)
    expect(detail).toMatch(/name="CourtyardShrubLo"/)
    expect(detail).toMatch(/name="CourtyardShrubHi"/)
    expect(detail).toMatch(/borrowTreeMeshes/)
    expect(detail).toMatch(/loader\.loadAsync/)
    expect(detail).toMatch(/tree_leaves/)
    expect(detail).toMatch(/tree_trunk/)
    expect(treeKindFromVertexCount('tree_leaves', 180)).toBe('lo')
    expect(treeKindFromVertexCount('tree_leaves', 1020)).toBe('hi')
    expect(treeKindFromVertexCount('tree_trunk', 28)).toBe('lo')
    expect(treeKindFromVertexCount('tree_trunk', 131)).toBe('hi')
    expect(treeKindFromVertexCount('tree_leaves_shadow', 180)).toBeNull()
    expect(detail).not.toMatch(/InstancedProp/)
    expect(detail).toContain('userData={{ twinTreeLod: true }}')
    expect(detail).not.toMatch(/(?:from\s+|import\()['"][^'"]*TreeLod/)
    expect(detail).not.toMatch(/useLoader\.preload/)
    expect(detail).not.toMatch(/from ['"]@react-three\/drei['"]/)
  })

  it('仍走 2600ms 晚载，不进 hardGate，也不重开 T100 / T134 檐口台阶 / T138', () => {
    expect(PODIUM_COURT_AFTER_FIRST_MS).toBe(2600)
    expect(EAVE_OUTSET_M).toBe(1)
    expect(EAVE_HEIGHT_M).toBe(1.5)
    expect(EAVE_BELOW_ROOF_M).toBe(1)
    expect(COURT_TERRACE_COUNT).toBe(5)
    const detail = read('./PodiumCourtDetail.tsx')
    const geometry = read('./geometry.ts')
    const plan = read('./plan.ts')
    const mount = read('./mount.ts')
    const site = read('../components/scene/Site.tsx')
    const fx = read('../components/scene/postfx/balancedFx.tsx')
    const scene = read('../components/Scene.tsx')
    expect(mount).toMatch(/afterFirstMs: 2600/)
    expect(detail).not.toMatch(/roof.?tile|瓦|MeshReflector|transmission/i)
    expect(geometry).not.toMatch(/roadRibbons|zebraStripes|circular lawn|南侧圆形/)
    expect(plan).toMatch(/不铺近场路网和南侧圆形大草坪（T138）/)
    expect(site).not.toMatch(/podium-court/)
    expect(fx).not.toMatch(/podium-court|PodiumCourtDetail|street-tree-lo|street-tree-hi/)
    expect(scene).not.toMatch(/podium-court|PodiumCourtDetail/)
    expect(detail).not.toMatch(/import\(['"]\.\/PodiumCourtDetail['"]\)/)
  })
})
