import { CatmullRomCurve3, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { _roots } from '@react-three/fiber'
import { useTwinStore } from '../store/store'
import { extrudeUp } from './extrude'
import { stampWorldGroundUv } from './groundTextures'
import { curtainMaterial, grassMaterial, roadMaterial, sidewalkMaterial, stoneMaterial } from './materials'
import { pageToWorld } from './scale'
import type { Ribbon } from './siteGeometry'

/**
 * 公开总平面图 04 以塔楼西北角、东北角和东楼南端配准。
 * 塔楼中心约在 (367, 168)，每米约 2.12 像素。圆形草坪在楼体西南、
 * 弧形车道以西。草坪和亭子体量按 09、12 实拍校对。
 * 这一组近场细部由首帧门闩后的场地模块挂载。
 */
function masterPlanToWorld(x: number, y: number): [number, number] {
  return [(x - 367) / 2.12, (y - 168) / 2.12]
}

export const SOUTH_LAWN = {
  center: masterPlanToWorld(165, 316),
  radius: 27.6,
  ringWidth: 3.2,
} as const

type Ring = Array<[number, number]>

/** 沿圆心在 XZ 平面上取正多边形，供挤出圆形草坪和环行人行。 */
export function circlePolygon(center: [number, number], radius: number, steps = 28): Array<[number, number]> {
  const points: Array<[number, number]> = []
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2
    points.push([center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius])
  }
  return points
}

export function southLawnOutline(): Array<[number, number]> {
  return circlePolygon(SOUTH_LAWN.center, SOUTH_LAWN.radius)
}

export function southLawnRingOuter(): Array<[number, number]> {
  return circlePolygon(SOUTH_LAWN.center, SOUTH_LAWN.radius + SOUTH_LAWN.ringWidth)
}

/** 南入口辅路独立于沿西侧公园边缘的弧形路。 */
export function nearfieldSpurRibbons(): Ribbon[] {
  return [
    { a: pageToWorld(1900, 2116.22), b: pageToWorld(1900, 1850), halfWidth: 3.6 },
    { a: pageToWorld(1900, 1850), b: pageToWorld(1750, 1700), halfWidth: 3.6 },
  ]
}

/** 总平面图 04 西侧道路沿红线外绕过塔楼，再接月明路。 */
export function westRoadCenterline(): Ring {
  const points: Ring = [
    pageToWorld(1201.4, 404.65), [-61, -42], [-69, -35],
    [-73, -22], [-73, -10], [-70, 5], [-64, 20], [-54, 34],
    [-41, 48], [-28, 64], [-20, 80], [-13, 99], [-6.5, 124],
    [-3.5, 138], [-0.5, 151], pageToWorld(1620.1, 2116.22),
  ]
  return new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z))).getPoints(80)
    .map(({ x, z }) => [x, z])
}

/** 连续车道和步道共用中心线，偏移处使用前后两段的平均方向。 */
export function pathOutline(points: Ring, halfWidth: number): Ring {
  const left: Ring = []
  const right: Ring = []
  points.forEach(([x, z], i) => {
    const before = points[Math.max(0, i - 1)]
    const after = points[Math.min(points.length - 1, i + 1)]
    const dx = after[0] - before[0]
    const dz = after[1] - before[1]
    const length = Math.hypot(dx, dz)
    const nx = -dz / length * halfWidth
    const nz = dx / length * halfWidth
    left.push([x + nx, z + nz])
    right.push([x - nx, z - nz])
  })
  return [...left, ...right.reverse()]
}

function lawnPoint(radius: number, degrees: number): [number, number] {
  const [x, z] = SOUTH_LAWN.center
  const angle = degrees * Math.PI / 180
  return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)]
}

function lawnSector(inner: number, outer: number, start: number, end: number): Ring {
  const count = Math.ceil((end - start) / 5) + 1
  const angles = Array.from({ length: count }, (_, i) => start + i * (end - start) / (count - 1))
  return [...angles.map(angle => lawnPoint(outer, angle)), ...angles.reverse().map(angle => lawnPoint(inner, angle))]
}

function surface(outline: Ring, height: number, material: Mesh['material'], name: string, y = 0): Mesh {
  const mesh = new Mesh(extrudeUp(outline, height, [], 'top'), material)
  mesh.name = name
  mesh.position.y = y
  mesh.receiveShadow = true
  return mesh
}

const parkRoofMaterial = new MeshStandardMaterial({ color: '#724e43', roughness: 0.83, metalness: 0.05 })

function parkPavilions(): Mesh[] {
  const inner = SOUTH_LAWN.radius + 12.9
  const outer = SOUTH_LAWN.radius + 20.3
  const roof = lawnSector(inner, outer, -29, 28)
  const curvedHall = lawnSector(inner + 0.6, outer - 0.6, -28, 27)
  const annex: Ring = [[-44.5, 62.7], [-36.4, 62.7], [-36.4, 87.5], [-44.5, 87.5]]
  const annexRoof: Ring = [[-45.1, 62.1], [-35.8, 62.1], [-35.8, 88.1], [-45.1, 88.1]]
  return [
    surface(curvedHall, 0.37, stoneMaterial, 'LawnPavilionBase', 0.1),
    surface(curvedHall, 3.33, curtainMaterial, 'LawnPavilion', 0.47),
    surface(roof, 0.34, parkRoofMaterial, 'LawnPavilionRoof', 3.8),
    surface(annex, 3.25, stoneMaterial, 'ParkAnnex', 0.12),
    surface(annexRoof, 0.32, parkRoofMaterial, 'ParkAnnexRoof', 3.37),
  ]
}

function parkWalks(): Mesh[] {
  const mainPath = SOUTH_LAWN.radius + 14.5
  const bands = [[31, 100], [110, 207], [216, 288], [296, 328]]
  const paths = bands.map(([start, end]) =>
    surface(lawnSector(mainPath, mainPath + 2.4, start, end), 0.13, sidewalkMaterial, 'ParkLoopWalk'))
  for (const angle of [31, 105, 212, 292]) {
    const line = [lawnPoint(SOUTH_LAWN.radius + SOUTH_LAWN.ringWidth - 0.1, angle), lawnPoint(mainPath + 1.4, angle)]
    paths.push(surface(pathOutline(line, 1.15), 0.13, sidewalkMaterial, 'ParkRadialWalk'))
  }
  // 东北步道接上沿路人行道。
  const approach: Ring = [lawnPoint(mainPath + 1, 318), [-58, 37], [-56, 37]]
  paths.push(surface(pathOutline(approach, 1.45), 0.13, sidewalkMaterial, 'ParkApproach'))
  return paths
}

function parkTrees(parent: Object3D): InstancedMesh[] {
  const sources = new Map<string, InstancedMesh>()
  parent.traverse(object => {
    if (!(object instanceof InstancedMesh) || Array.isArray(object.material)) return
    if (object.name === 'tree_leaves_shadow' || object.userData.twinTreeLod) return
    const name = object.material.name
    if (name === 'tree_leaves' || name === 'tree_trunk') sources.set(name, object)
  })
  const placements = Array.from({ length: 27 }, (_, i) => ({
    point: lawnPoint(SOUTH_LAWN.radius + 8.7 + (i % 3) * 1.2, 34 + i * 11.2),
    scale: 0.54 + (i % 5) * 0.081,
  })).filter((_, i) => ![6, 15, 23].includes(i))
  const dummy = new Object3D()
  return [...sources.values()].map(source => {
    const trees = new InstancedMesh(source.geometry, source.material, placements.length)
    trees.name = 'LawnTreeInstances'
    // 这组采用独立的株距，避免行道树 LOD 用街边的实例矩阵覆盖它。
    trees.userData.twinTreeLod = true
    placements.forEach(({ point: [x, z], scale }, i) => {
      dummy.position.set(x, 0.12, z)
      dummy.rotation.y = i * 1.7
      dummy.scale.setScalar(scale)
      dummy.updateMatrix()
      trees.setMatrixAt(i, dummy.matrix)
    })
    trees.instanceMatrix.needsUpdate = true
    trees.computeBoundingSphere()
    trees.receiveShadow = true
    return trees
  })
}

function ribbonMesh(ribbons: Ribbon[], y: number, material: typeof roadMaterial, name: string): Mesh {
  const parts = ribbons.map((ribbon) => {
    const dx = ribbon.b[0] - ribbon.a[0]
    const dz = ribbon.b[1] - ribbon.a[1]
    const geometry = new PlaneGeometry(Math.max(Math.hypot(dx, dz), 0.1), ribbon.halfWidth * 2)
    geometry.rotateX(-Math.PI / 2)
    geometry.rotateY(-Math.atan2(dz, dx))
    geometry.translate((ribbon.a[0] + ribbon.b[0]) / 2, y, (ribbon.a[1] + ribbon.b[1]) / 2)
    return geometry
  })
  const merged = mergeGeometries(parts)
  parts.forEach((geometry) => geometry.dispose())
  if (!merged) throw new Error('近场辅路几何为空')
  stampWorldGroundUv(merged)
  const mesh = new Mesh(merged, material)
  mesh.name = name
  mesh.receiveShadow = true
  return mesh
}

let mounted: Mesh[] = []
let observingPresentation = false

function findParkParent(): Mesh['parent'] | null {
  let park: Mesh | undefined
  for (const root of _roots.values()) {
    root.store.getState().scene.traverse((object) => {
      if (!park && object.name === 'Park' && object instanceof Mesh) park = object
    })
    if (park) break
  }
  return park?.parent ?? null
}

/** 挂到 Park 所在组，白模切回实景时把晚载几何接到新组。 */
export function mountNearfieldLawn(attempt = 0): void {
  if (typeof document === 'undefined') return
  if (!observingPresentation) {
    observingPresentation = true
    useTwinStore.subscribe((state, previous) => {
      if (state.presentation === 'lit' && previous.presentation !== state.presentation) {
        window.requestAnimationFrame(() => mountNearfieldLawn())
      }
    })
  }
  if (useTwinStore.getState().presentation !== 'lit') return
  const parent = findParkParent()
  if (!parent) {
    if (attempt >= 8) return
    window.requestAnimationFrame(() => mountNearfieldLawn(attempt + 1))
    return
  }
  if (mounted.length > 0) {
    if (mounted[0].parent !== parent) parent.add(...mounted)
    void window.__twinInvalidate?.()
    return
  }
  const lawn = new Mesh(extrudeUp(southLawnOutline(), 0.18, [], 'top'), grassMaterial)
  lawn.name = 'SouthLawn'
  lawn.renderOrder = 1
  lawn.receiveShadow = true
  const ring = new Mesh(extrudeUp(southLawnRingOuter(), 0.1, [southLawnOutline()], 'top'), sidewalkMaterial)
  ring.name = 'SouthLawnRing'
  ring.receiveShadow = true
  const spurs = nearfieldSpurRibbons()
  const sidewalks = ribbonMesh(
    spurs.map((ribbon) => ({ ...ribbon, halfWidth: ribbon.halfWidth + 3.2 })),
    0.08,
    sidewalkMaterial,
    'NearfieldSpurSidewalks',
  )
  const roads = ribbonMesh(spurs, 0.12, roadMaterial, 'NearfieldSpurRoads')
  const westRoad = westRoadCenterline()
  const westWalk = surface(pathOutline(westRoad, 5.4), 0.08, sidewalkMaterial, 'WestRoadSidewalk')
  const westAsphalt = surface(pathOutline(westRoad, 3.65), 0.12, roadMaterial, 'WestCurveRoad')
  mounted = [lawn, ring, sidewalks, roads, westWalk, westAsphalt,
    ...parkWalks(), ...parkPavilions(), ...parkTrees(parent)]
  parent.add(...mounted)
  void window.__twinInvalidate?.()
}
