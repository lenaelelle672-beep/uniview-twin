import { EAST_ROOF_SLAB_M } from '../data/levels'
import { Earcut } from 'three/src/extras/Earcut.js'
import { courtyardHole, eastUpperOutline, EAST_ROOF_M, PODIUM_HEIGHT_M } from '../scene/massing'
import {
  COURT_CURB_HEIGHT_M,
  COURT_CURB_WIDTH_M,
  COURT_CURB_Y_M,
  COURT_DEPTH_M,
  COURT_PLANT_BAND_WIDTH_M,
  COURT_PLANT_INNER_GAP_M,
  COURT_PLANT_INNER_LIFT_M,
  COURT_PLANT_INNER_WIDTH_M,
  COURT_PLANT_LIFT_M,
  COURT_PLANT_MARGIN_M,
  COURT_SHRUB_INNER_COUNT,
  COURT_SHRUB_INNER_SCALE,
  COURT_SHRUB_OUTER_COUNT,
  COURT_SHRUB_OUTER_SCALE,
  COURT_STEP_COUNT,
  COURT_STEP_TOP_Y_M,
  EAST_ROOF_GRASS_INSET_M,
  EAVE_HEIGHT_M,
  EAVE_BELOW_ROOF_M,
  ROOF_GRASS_THICKNESS_M,
  courtStepInset,
  courtStepRiseM,
  offsetToward,
  ringCentroid,
} from './plan'

export interface MeshArrays {
  positions: number[]
  normals: number[]
  uvs: number[]
  indices: number[]
}

function emptyMesh(): MeshArrays {
  return { positions: [], normals: [], uvs: [], indices: [] }
}

function pushVertex(mesh: MeshArrays, x: number, y: number, z: number) {
  const index = mesh.positions.length / 3
  mesh.positions.push(x, y, z)
  mesh.uvs.push(x, -z)
  mesh.normals.push(0, 0, 0)
  return index
}

function addTriangle(mesh: MeshArrays, a: number, b: number, c: number) {
  const px = mesh.positions
  const ax = px[a * 3] ?? 0
  const ay = px[a * 3 + 1] ?? 0
  const az = px[a * 3 + 2] ?? 0
  const bx = px[b * 3] ?? 0
  const by = px[b * 3 + 1] ?? 0
  const bz = px[b * 3 + 2] ?? 0
  const cx = px[c * 3] ?? 0
  const cy = px[c * 3 + 1] ?? 0
  const cz = px[c * 3 + 2] ?? 0
  const abx = bx - ax
  const aby = by - ay
  const abz = bz - az
  const acx = cx - ax
  const acy = cy - ay
  const acz = cz - az
  const nx = aby * acz - abz * acy
  const ny = abz * acx - abx * acz
  const nz = abx * acy - aby * acx
  mesh.indices.push(a, b, c)
  for (const i of [a, b, c]) {
    mesh.normals[i * 3] = (mesh.normals[i * 3] ?? 0) + nx
    mesh.normals[i * 3 + 1] = (mesh.normals[i * 3 + 1] ?? 0) + ny
    mesh.normals[i * 3 + 2] = (mesh.normals[i * 3 + 2] ?? 0) + nz
  }
}

function normalizeNormals(mesh: MeshArrays) {
  for (let i = 0; i < mesh.normals.length; i += 3) {
    const nx = mesh.normals[i] ?? 0
    const ny = mesh.normals[i + 1] ?? 0
    const nz = mesh.normals[i + 2] ?? 0
    const len = Math.hypot(nx, ny, nz) || 1
    mesh.normals[i] = nx / len
    mesh.normals[i + 1] = ny / len
    mesh.normals[i + 2] = nz / len
  }
}

type Ring = Array<[number, number]>

function addSlab(mesh: MeshArrays, points: Ring, y0: number, y1: number) {
  // Earcut returns positive winding in XZ, which faces down in a Y-up scene.
  const faces = Earcut.triangulate(points.flat())
  const top = points.map(([x, z]) => pushVertex(mesh, x, y1, z))
  for (let i = 0; i < faces.length; i += 3) {
    addTriangle(mesh, top[faces[i]], top[faces[i + 2]], top[faces[i + 1]])
  }
  const signedArea = points.reduce((sum, [x, z], i) => {
    const next = points[(i + 1) % points.length]
    return sum + x * next[1] - z * next[0]
  }, 0)
  addWall(mesh, signedArea > 0 ? points.slice().reverse() : points, y0, y1)
}

function topTriangle(mesh: MeshArrays, a: number, b: number, c: number) {
  const p = mesh.positions
  const dy = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) -
    (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2])
  if (dy >= 0) addTriangle(mesh, a, b, c)
  else addTriangle(mesh, a, c, b)
}

function addBand(mesh: MeshArrays, outer: Array<[number, number]>, inner: Array<[number, number]>, y: number, thickness: number) {
  const count = Math.min(outer.length, inner.length)
  if (count < 3) return
  const y1 = y + thickness
  for (let i = 0; i < count; i += 1) {
    const j = (i + 1) % count
    const ox0 = outer[i]?.[0] ?? 0
    const oz0 = outer[i]?.[1] ?? 0
    const ox1 = outer[j]?.[0] ?? 0
    const oz1 = outer[j]?.[1] ?? 0
    const ix0 = inner[i]?.[0] ?? 0
    const iz0 = inner[i]?.[1] ?? 0
    const ix1 = inner[j]?.[0] ?? 0
    const iz1 = inner[j]?.[1] ?? 0
    const a = pushVertex(mesh, ox0, y1, oz0)
    const b = pushVertex(mesh, ox1, y1, oz1)
    const c = pushVertex(mesh, ix1, y1, iz1)
    const d = pushVertex(mesh, ix0, y1, iz0)
    topTriangle(mesh, a, b, c)
    topTriangle(mesh, a, c, d)
    if (thickness > 1e-4) {
      const e = pushVertex(mesh, ox0, y, oz0)
      const f = pushVertex(mesh, ox1, y, oz1)
      const g = pushVertex(mesh, ix1, y, iz1)
      const h = pushVertex(mesh, ix0, y, iz0)
      addTriangle(mesh, e, h, g)
      addTriangle(mesh, e, g, f)
    }
  }
}

function addWall(mesh: MeshArrays, ring: Array<[number, number]>, y0: number, y1: number) {
  const count = ring.length
  for (let i = 0; i < count; i += 1) {
    const j = (i + 1) % count
    const a = pushVertex(mesh, ring[i]?.[0] ?? 0, y0, ring[i]?.[1] ?? 0)
    const b = pushVertex(mesh, ring[j]?.[0] ?? 0, y0, ring[j]?.[1] ?? 0)
    const c = pushVertex(mesh, ring[j]?.[0] ?? 0, y1, ring[j]?.[1] ?? 0)
    const d = pushVertex(mesh, ring[i]?.[0] ?? 0, y1, ring[i]?.[1] ?? 0)
    addTriangle(mesh, a, b, c)
    addTriangle(mesh, a, c, d)
  }
}

function finish(mesh: MeshArrays): MeshArrays {
  normalizeNormals(mesh)
  return mesh
}

function addPodiumRoofGrass(mesh: MeshArrays) {
  // The arcade has a pale metal roof. Planting is set back on its broad inner terrace.
  const top = PODIUM_HEIGHT_M + EAVE_HEIGHT_M - EAVE_BELOW_ROOF_M
  addSlab(mesh, [[5, 19], [22, 20.8], [35, 28], [46, 40], [49, 52],
    [45, 42], [34, 31], [21, 24], [5, 21]], top, top + ROOF_GRASS_THICKNESS_M)
}

function addEastRoofGrass(mesh: MeshArrays) {
  const roof = eastUpperOutline()
  const right = Math.max(...roof.map(([x]) => x)) - EAST_ROOF_GRASS_INSET_M
  const top = EAST_ROOF_SLAB_M + ROOF_GRASS_THICKNESS_M
  addSlab(mesh, [[right - 4.2, 11], [right, 11], [right, 111],
    [40.5, 111], [42.1, 107.6], [right - 4.2, 107.6]], EAST_ROOF_SLAB_M, top)
  addSlab(mesh, [[38.8, 108], [54.9, 55.5], [58.2, 54.7], [42.5, 108]], EAST_ROOF_SLAB_M, top)
  addSlab(mesh, [[57, 13], [92, 13], [92, 17], [60, 17], [60, 34], [57, 29]], EAST_ROOF_SLAB_M, top)
}

function rect(x: number, z: number, width: number, depth: number): Ring {
  return [[x, z], [x + width, z], [x + width, z + depth], [x, z + depth]]
}

/** Two low service courts read separately from the perimeter planting in the aerial. */
export function makeRoofServices() {
  const housings = emptyMesh()
  const vents = emptyMesh()
  for (const [x, z, w, d] of [[67, 20, 22, 31], [54, 73, 30, 24]]) {
    addSlab(housings, rect(x, z, w, d), EAST_ROOF_SLAB_M, EAST_ROOF_SLAB_M + 1.35)
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const vx = x + 2 + col * (w - 4) / 2
        const vz = z + 2 + row * (d - 4) / 3
        addSlab(vents, rect(vx, vz, 4.2, 3.2), EAST_ROOF_SLAB_M + 1.35, EAST_ROOF_SLAB_M + 1.95)
      }
    }
  }
  // Inner face and coping. The outer curtain already reaches the parapet datum.
  const parapet = emptyMesh()
  const ring = eastUpperOutline()
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i]
    const [endX, endZ] = ring[(i + 1) % ring.length]
    const length = Math.hypot(endX - x, endZ - z)
    if (length < 0.01) continue
    const nx = (z - endZ) / length
    const nz = (endX - x) / length
    addSlab(parapet, [[x + nx * 0.03, z + nz * 0.03], [endX + nx * 0.03, endZ + nz * 0.03],
      [endX + nx * 0.35, endZ + nz * 0.35], [x + nx * 0.35, z + nz * 0.35]], EAST_ROOF_SLAB_M, EAST_ROOF_M)
  }
  return { housings: finish(housings), vents: finish(vents), parapet: finish(parapet) }
}

export function makePodiumRoofGrassMesh(): MeshArrays {
  const mesh = emptyMesh()
  addPodiumRoofGrass(mesh)
  return finish(mesh)
}

export function makeEastRoofGrassMesh(): MeshArrays {
  const mesh = emptyMesh()
  addEastRoofGrass(mesh)
  return finish(mesh)
}

/** 裙房屋面草板 + 东楼顶草板。T142 把东楼顶也铺上。 */
export function makeRoofGrassMesh(): MeshArrays {
  const mesh = emptyMesh()
  addPodiumRoofGrass(mesh)
  addEastRoofGrass(mesh)
  return finish(mesh)
}

// Planting islands from the public master plan. The space between them is
// the existing paved walk, including the fork beside the sunken court.
const gardenBeds: Ring[] = [
  [[-38, 17], [-27, 26], [-5, 28], [-3, 41], [1, 54], [-11, 47], [-28, 38]],
  [[-24, 42], [-9, 48], [1, 55], [1, 63], [-7, 72], [-15, 57]],
  [[2, 69], [10, 69], [27, 77], [34, 87], [36, 105], [24, 96], [12, 85]],
  [[-5, 80], [0, 74], [10, 85], [24, 99], [26, 111], [6, 112], [2, 102]],
  [[17, 71], [37, 76], [38, 95], [32, 83]],
  [[65, 109], [99, 109], [99, 115], [66, 115]],
  [[104, 7], [110, 8], [110, 107], [104, 111]],
]

function roundedBed(points: Ring): Ring {
  // Cut each corner twice to make the planted edges turn with the paths.
  for (let pass = 0; pass < 2; pass++) {
    const rounded: Ring = []
    points.forEach(([x, z], i) => {
      const [nx, nz] = points[(i + 1) % points.length]
      rounded.push([0.8*x + 0.2*nx, 0.8*z + 0.2*nz], [0.2*x + 0.8*nx, 0.2*z + 0.8*nz])
    })
    points = rounded
  }
  return points
}

export function makeGardenBeds(): MeshArrays {
  const mesh = emptyMesh()
  for (const bed of gardenBeds) addSlab(mesh, roundedBed(bed), 0.14, 0.33)
  return finish(mesh)
}

export function makeCourtCurbMesh(): MeshArrays {
  const ring = courtyardHole()
  const focus = ringCentroid(ring)
  const outer = offsetToward(ring, -COURT_CURB_WIDTH_M / 2, focus)
  const inner = offsetToward(ring, COURT_CURB_WIDTH_M / 2, focus)
  const mesh = emptyMesh()
  addBand(mesh, outer, inner, COURT_CURB_Y_M, COURT_CURB_HEIGHT_M)
  addWall(mesh, outer, COURT_CURB_Y_M, COURT_CURB_Y_M + COURT_CURB_HEIGHT_M)
  addWall(mesh, inner, COURT_CURB_Y_M, COURT_CURB_Y_M + COURT_CURB_HEIGHT_M)
  return finish(mesh)
}

export function makeCourtTreadMesh(): MeshArrays {
  const ring = courtyardHole()
  const focus = ringCentroid(ring)
  const rise = courtStepRiseM()
  const mesh = emptyMesh()
  for (let i = 0; i < COURT_STEP_COUNT; i += 1) {
    const outer = offsetToward(ring, courtStepInset(i), focus)
    const inner = offsetToward(ring, courtStepInset(i + 1), focus)
    const y = COURT_STEP_TOP_Y_M - i * rise
    addBand(mesh, outer, inner, y - 0.06, 0.06)
  }
  return finish(mesh)
}

export function makeCourtRiserMesh(): MeshArrays {
  const ring = courtyardHole()
  const focus = ringCentroid(ring)
  const rise = courtStepRiseM()
  const mesh = emptyMesh()
  for (let i = 0; i < COURT_STEP_COUNT; i += 1) {
    const inner = offsetToward(ring, courtStepInset(i + 1), focus)
    const y1 = COURT_STEP_TOP_Y_M - i * rise
    const y0 = i === COURT_STEP_COUNT - 1 ? -COURT_DEPTH_M : COURT_STEP_TOP_Y_M - (i + 1) * rise
    addWall(mesh, inner, y0, y1)
  }
  return finish(mesh)
}

function courtPlantBandInsets() {
  const outerStart = courtStepInset(COURT_STEP_COUNT) + COURT_PLANT_MARGIN_M
  const outerEnd = outerStart + COURT_PLANT_BAND_WIDTH_M
  const innerStart = outerEnd + COURT_PLANT_INNER_GAP_M
  const innerEnd = innerStart + COURT_PLANT_INNER_WIDTH_M
  return { outerStart, outerEnd, innerStart, innerEnd }
}

export function makeCourtPlantMesh(): MeshArrays {
  const ring = courtyardHole()
  const focus = ringCentroid(ring)
  const inset = courtPlantBandInsets()
  const mesh = emptyMesh()
  addBand(
    mesh,
    offsetToward(ring, inset.outerStart, focus),
    offsetToward(ring, inset.outerEnd, focus),
    -COURT_DEPTH_M,
    COURT_PLANT_LIFT_M,
  )
  addBand(
    mesh,
    offsetToward(ring, inset.innerStart, focus),
    offsetToward(ring, inset.innerEnd, focus),
    -COURT_DEPTH_M,
    COURT_PLANT_INNER_LIFT_M,
  )
  return finish(mesh)
}

export interface CourtShrubPlacement {
  x: number
  y: number
  z: number
  rotY: number
  scale: number
  /** 外圈用 hi、内圈用 lo，都在晚载模块里实例化，不重开行道树 LOD 组件。 */
  asset: 'lo' | 'hi'
}

function ringPerimeter(points: Array<[number, number]>): number {
  let sum = 0
  const n = points.length
  for (let i = 0; i < n; i += 1) {
    const [x0, z0] = points[i] ?? [0, 0]
    const [x1, z1] = points[(i + 1) % n] ?? [0, 0]
    sum += Math.hypot(x1 - x0, z1 - z0)
  }
  return sum
}

function sampleRing(points: Array<[number, number]>, count: number): Array<[number, number]> {
  if (count <= 0 || points.length < 2) return []
  const total = ringPerimeter(points)
  if (total < 1e-6) return []
  const step = total / count
  const samples: Array<[number, number]> = []
  let travelled = 0
  let edgeIndex = 0
  let nextAt = 0
  const n = points.length
  while (samples.length < count && edgeIndex < n * 2) {
    const i = edgeIndex % n
    const j = (i + 1) % n
    const x0 = points[i]?.[0] ?? 0
    const z0 = points[i]?.[1] ?? 0
    const x1 = points[j]?.[0] ?? 0
    const z1 = points[j]?.[1] ?? 0
    const edge = Math.hypot(x1 - x0, z1 - z0)
    if (edge > 1e-8) {
      while (samples.length < count && nextAt <= travelled + edge + 1e-9) {
        const t = (nextAt - travelled) / edge
        samples.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t])
        nextAt += step
      }
    }
    travelled += edge
    edgeIndex += 1
  }
  return samples
}

/** 下沉庭院两圈矮树/灌木：外圈略高，内圈略矮。落在已有草带上。 */
export function makeCourtShrubPlacements(): CourtShrubPlacement[] {
  const ring = courtyardHole()
  const focus = ringCentroid(ring)
  const inset = courtPlantBandInsets()
  const outerMid = offsetToward(ring, (inset.outerStart + inset.outerEnd) / 2, focus)
  const innerMid = offsetToward(ring, (inset.innerStart + inset.innerEnd) / 2, focus)
  const placements: CourtShrubPlacement[] = []
  sampleRing(outerMid, COURT_SHRUB_OUTER_COUNT).forEach(([x, z], i) => {
    placements.push({
      x,
      y: -COURT_DEPTH_M + COURT_PLANT_LIFT_M,
      z,
      rotY: i * 1.7,
      scale: COURT_SHRUB_OUTER_SCALE,
      asset: 'hi',
    })
  })
  sampleRing(innerMid, COURT_SHRUB_INNER_COUNT).forEach(([x, z], i) => {
    placements.push({
      x,
      y: -COURT_DEPTH_M + COURT_PLANT_INNER_LIFT_M,
      z,
      rotY: i * 1.9 + 0.4,
      scale: COURT_SHRUB_INNER_SCALE,
      asset: 'lo',
    })
  })
  return placements
}

export function meshBounds(mesh: MeshArrays) {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i] ?? 0
    const y = mesh.positions[i + 1] ?? 0
    const z = mesh.positions[i + 2] ?? 0
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    maxZ = Math.max(maxZ, z)
  }
  return { minX, minY, minZ, maxX, maxY, maxZ }
}

export function meshVertexCount(mesh: MeshArrays): number {
  return mesh.positions.length / 3
}
