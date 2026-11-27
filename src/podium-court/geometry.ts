import { EAST_ROOF_SLAB_M } from '../data/levels'
import { Earcut } from 'three/src/extras/Earcut.js'
import { eastUpperOutline, EAST_ROOF_M, finsAlong, outset, podiumFocus, podiumFrontArc, podiumOutline, PODIUM_HEIGHT_M } from '../scene/massing'
import { ARC_CENTER_PAGE, PLAZA_INNER_M, PLAZA_OUTER_M, PLAZA_START_DEG } from '../scene/plan'
import { pageToWorld } from '../scene/scale'
import { COURT_DEPTH_M } from '../scene/siteGeometry'
import {
  PODIUM_ARCADE_HEIGHT_M,
  PODIUM_ARCADE_RECESS_M,
  podiumArcadeGlassOutline,
} from '../scene/podiumArcadePlan'
import {
  COURT_CURB_HEIGHT_M, COURT_CURB_WIDTH_M, COURT_CURB_Y_M, COURT_STAIR_SECTORS,
  COURT_STEP_TOP_Y_M, COURT_TERRACE_COUNT, COURT_TREAD_DEPTH_M, RISERS_PER_FLIGHT,
  EAST_ROOF_GRASS_INSET_M, EAVE_OUTSET_M, eaveTopY, ROOF_GRASS_THICKNESS_M,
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

function addSlab(mesh: MeshArrays, points: Ring, y0: number, y1: number, sides = mesh) {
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
  addWall(sides, signedArea > 0 ? points.slice().reverse() : points, y0, y1)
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

function arcadeStrip(points: Ring, towardsCourt: number, thickness: number): Ring {
  const front: Ring = []
  const back: Ring = []
  points.forEach(([x, z], i) => {
    const previous = points[Math.max(i - 1, 0)]
    const next = points[Math.min(i + 1, points.length - 1)]
    const dx = next[0] - previous[0]
    const dz = next[1] - previous[1]
    const length = Math.hypot(dx, dz)
    const [nx, nz] = [dz / length, -dx / length]
    front.push([x + nx * towardsCourt, z + nz * towardsCourt])
    back.push([x + nx * (towardsCourt - thickness), z + nz * (towardsCourt - thickness)])
  })
  return [...front, ...back.reverse()]
}

function arcadeProfile(x: number, z: number, rotation: number, width: number, depth: number): Ring {
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  return [
    [-width / 2, -depth / 2], [width / 2, -depth / 2],
    [width / 2, depth / 2], [-width / 2, depth / 2],
  ].map(([u, v]) => [x + cos * u + sin * v, z - sin * u + cos * v])
}

/** 图 13–15：白铝下框连续转弯，南端宽包边落地，底层门窗留在柱列之后。 */
export function makeArcadeFinish(): MeshArrays {
  const mesh = emptyMesh()
  const arc = podiumFrontArc()
  const head = PODIUM_ARCADE_HEIGHT_M
  addSlab(mesh, arcadeStrip(arc, 0.4, 0.46), head - 0.08, head + 0.49)
  const [south, north] = [arc[0], arc[arc.length - 1]]
  // 南端端柱在通廊外沿，和门厅玻璃/雨棚下的通行开口错开。
  addSlab(mesh, arcadeProfile(south[0] + 0.5, south[1] - 0.6, -Math.PI / 2, 1.9, 1.8), 0.14, PODIUM_HEIGHT_M - 0.9)
  addSlab(mesh, arcadeProfile(north[0] + 0.3, north[1] + 0.4, Math.PI, 1.35, 1.0), head - 0.08, PODIUM_HEIGHT_M - 0.9)
  return finish(mesh)
}

export function makeArcadeWindowFrames(): MeshArrays {
  const mesh = emptyMesh()
  const outline = podiumArcadeGlassOutline(PODIUM_ARCADE_RECESS_M - 0.12)
  // podiumArcadeGlassOutline 把两条边合成一圈。沿朝外的那条边布窗挺。
  const front = outline.slice(0, outline.length / 2)
  for (const { x, z, rotY } of finsAlong(front, 1.55, podiumFocus(), 0.035)) {
    addSlab(mesh, arcadeProfile(x, z, rotY, 0.068, 0.11), 0.14, PODIUM_ARCADE_HEIGHT_M)
  }
  addSlab(mesh, arcadeStrip(front, 0.08, 0.13), 2.7, 2.78)
  addSlab(mesh, arcadeStrip(front, 0.1, 0.14), 0.14, 0.29)
  return finish(mesh)
}

/** 图 09、13：浅灰屋面沿庭院侧收在白色压顶内。压顶宽、高按照片估算。 */
export function makePodiumRoof() {
  const deck = emptyMesh()
  const coping = emptyMesh()
  const top = eaveTopY(PODIUM_HEIGHT_M)
  const outline = outset(podiumOutline(), EAVE_OUTSET_M, podiumFocus())
  const front = outline.slice(0, podiumFrontArc().length)
  const rim = arcadeStrip(front, 0, 0.95)
  // Both meshes use the same inner edge, including the straight end bays.
  const inner = rim.slice(front.length).reverse()
  addSlab(deck, [...inner, ...outline.slice(front.length)], top, top + 0.06)
  addSlab(coping, rim, top, top + 0.48)
  return { deck: finish(deck), coping: finish(coping) }
}

function addEastRoofGrass(mesh: MeshArrays) {
  const roof = eastUpperOutline()
  const right = Math.max(...roof.map(([x]) => x)) - EAST_ROOF_GRASS_INSET_M
  const top = EAST_ROOF_SLAB_M + ROOF_GRASS_THICKNESS_M
  addSlab(mesh, [[right - 3, 11.8], [right, 11.8], [right, 110.2],
    [41.9, 110.2], [44.2, 103.4], [right - 3, 103.4]], EAST_ROOF_SLAB_M, top)
  // 图 09：弧形屋盖嵌在一块连续的种植区内，机组和绿地间留出维护通道。
  addSlab(mesh, [[40.4, 106], [56.6, 49.2], [56.3, 37], [54.3, 31.6],
    [75, 31.6], [75, 65.8], [55.8, 65.8], [43.6, 106]], EAST_ROOF_SLAB_M, top)
  addSlab(mesh, [[58, 12.2], [93, 12.2], [93, 16.6], [61, 16.6], [61, 32], [58, 28]], EAST_ROOF_SLAB_M, top)
}

function rect(x: number, z: number, width: number, depth: number): Ring {
  return [[x, z], [x + width, z], [x + width, z + depth], [x, z + depth]]
}

// Use the inner roof edge on the master plan (04) as the chord of the pale roof in photo 09.
// Its low rise is estimated from the photograph. The drawing does not identify its construction.
function addCurvedRoof(pads: MeshArrays, panels: MeshArrays, roof: number) {
  const rimY = roof + 0.55
  const courses = 18
  function section(t: number) {
    const u = (1 - Math.cos(Math.PI * t)) / 2
    const z = 34 + 30.5 * u
    const westX = z < 38 ? 55.6 + (z - 34) * 0.2
      : z < 49 ? 56.4 + (z - 38) * 0.04 : 56.84 - (z - 49) * 0.31
    const spread = Math.sin(Math.PI * t)
    return { westX, z, width: 16 * spread, skew: (u - 0.5) * 3 * spread }
  }
  const west: Ring = []
  const east: Ring = []
  for (let i = 0; i <= courses; i++) {
    const s = section(i / courses)
    west.push([s.westX, s.z])
    if (i > 0 && i < courses) east.push([s.westX + s.width, s.z + s.skew])
  }
  addSlab(pads, [...west, ...east.reverse()], roof, rimY)

  for (let i = 0; i < courses; i++) {
    // Leave a narrow joint between the pale bands and expose the continuous rim beneath.
    const rows = [(i + 0.02) / courses, (i + 0.98) / courses].map(t => {
      const s = section(t)
      return [0, 0.25, 0.5, 0.75, 1].map(v => pushVertex(panels,
        s.westX + v * s.width, rimY + 0.035 + s.width * 0.03 * Math.sin(Math.PI * v), s.z + v * s.skew,
      ))
    })
    const [north, south] = rows
    for (let j = 0; j < north.length - 1; j++) {
      addTriangle(panels, north[j], south[j], north[j + 1])
      addTriangle(panels, north[j + 1], south[j], south[j + 1])
    }
  }
}

/** Low equipment banks sit on individual pads along the planted roof margin. */
export function makeRoofServices() {
  const pads = emptyMesh()
  const housings = emptyMesh()
  const vents = emptyMesh()
  const roof = EAST_ROOF_SLAB_M
  const padTop = roof + 0.18
  const banks = [
    [59, 18, 21, 12], [78, 34, 15, 13],
    [62, 66.5, 17, 9], [54, 77, 24, 14], [50, 94, 26, 8],
  ]
  for (const [x, z, width, depth] of banks) {
    addSlab(pads, rect(x, z, width, depth), roof, padTop)
    const columns = Math.floor((width - 2) / 5)
    const rows = depth >= 12 ? 2 : 1
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const vx = x + 1.3 + col * (width - 2) / columns
        const vz = z + 1.3 + row * (depth - 2) / rows
        const high = (row + col) % 3 === 0
        const top = padTop + (high ? 1.45 : 0.82)
        const length = high ? 3.9 : 3.25
        addSlab(housings, rect(vx, vz, length, 2.7), padTop, top)
        addSlab(vents, rect(vx + 0.3, vz + 0.36, length - 0.6, 1.98), top, top + 0.12)
      }
    }
  }
  addCurvedRoof(pads, housings, roof)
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
  return { pads: finish(pads), housings: finish(housings), vents: finish(vents), parapet: finish(parapet) }
}

export function makeEastRoofGrassMesh(): MeshArrays {
  const mesh = emptyMesh()
  addEastRoofGrass(mesh)
  return finish(mesh)
}

// Planting islands from the public master plan. The space between them is
// the existing paved walk, including the fork beside the sunken court.
const gardenBeds: Ring[] = [
  [[-57, -23], [-41, -23], [-35, -18], [-35, -7], [-41, -11], [-55, -11]],
  [[-54, -6], [-47, -5], [-40, 0], [-39, 11], [-42, 19], [-48, 15], [-53, 7]],
  [[-31, 18.5], [-23, 18.5], [-17, 21], [-21, 22.5], [-29, 22]],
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

const [courtX, courtZ] = pageToWorld(...ARC_CENTER_PAGE)
const upperLandingEnd = PLAZA_INNER_M + 0.66
const lowerLandingStart = PLAZA_OUTER_M - 2.8
const flightRun = (lowerLandingStart - upperLandingEnd) / COURT_TERRACE_COUNT
const rise = (COURT_STEP_TOP_Y_M + COURT_DEPTH_M) / (COURT_TERRACE_COUNT * RISERS_PER_FLIGHT)
const [northStair, southStair] = COURT_STAIR_SECTORS
const gardens = [[PLAZA_START_DEG, northStair[0]], [northStair[1], southStair[0]], [southStair[1], 0]]

function polarPoint(radius: number, degrees: number): [number, number] {
  const angle = degrees * Math.PI / 180
  return [courtX + radius * Math.cos(angle), courtZ + radius * Math.sin(angle)]
}

// A shared set of arc vertices keeps the continuous landings flush with every step.
const courtAngles = [...new Set([
  ...Array.from({ length: 28 }, (_, i) => -3 * i), ...northStair, ...southStair,
])].sort((a, b) => a - b)

function sector(inner: number, outer: number, start: number, end: number): Ring {
  const angles = [start, ...courtAngles.filter(a => a > start && a < end), end]
  return [...angles.map(a => polarPoint(outer, a)), ...angles.reverse().map(a => polarPoint(inner, a))]
}

export interface CourtShrubPlacement {
  x: number
  y: number
  z: number
  rotY: number
  scale: number
  asset: 'lo' | 'hi'
}

// 图 13、14：一层连廊面向 B1 的外沿是连续矮绿篱。花池和叶冠宽高按照片估算。
function addPromenadePlanter(curb: MeshArrays, plants: MeshArrays) {
  const radius = PLAZA_OUTER_M + 0.16
  const soilY = COURT_CURB_Y_M + COURT_CURB_HEIGHT_M
  addSlab(curb, sector(radius - 0.38, radius + 0.38, PLAZA_START_DEG, 0), COURT_CURB_Y_M, soilY)

  // A single rounded canopy shares the terrace planting mesh and its material.
  const sections = Math.ceil(Math.abs(PLAZA_START_DEG) * Math.PI / 180 * radius / 0.65)
  const start = PLAZA_START_DEG + 0.4
  const end = -0.4
  const profile = [[-0.31, 0], [-0.30, 0.66], [-0.15, 1], [0.16, 0.96], [0.30, 0.62], [0.31, 0]]
  let previous: number[] = []
  for (let i = 0; i <= sections; i++) {
    const angle = start + (end - start) * i / sections
    const height = 0.31 + 0.045 * Math.sin(i * 1.7) + 0.035 * Math.sin(i * 0.6)
    const row = profile.map(([offset, fraction]) => {
      const [x, z] = polarPoint(radius + offset, angle)
      return pushVertex(plants, x, soilY + height * fraction, z)
    })
    if (i === 0 || i === sections) {
      for (let j = 1; j < row.length - 1; j++) {
        if (i === 0) addTriangle(plants, row[0], row[j], row[j + 1])
        else addTriangle(plants, row[0], row[j + 1], row[j])
      }
    }
    for (let j = 1; j < previous.length; j++) {
      addTriangle(plants, previous[j - 1], row[j - 1], row[j])
      addTriangle(plants, previous[j - 1], row[j], previous[j])
    }
    previous = row
  }
}

// Each flight meets the continuous curved landing at the foot of its seven risers.
// Both stair aisles descend from the park edge towards the B1 facade (drawings 01/05, photo 14).
export function makeCourtLandscape() {
  const curb = emptyMesh()
  const treads = emptyMesh()
  const risers = emptyMesh()
  const plants = emptyMesh()
  const shrubs: CourtShrubPlacement[] = []
  const halfCurb = COURT_CURB_WIDTH_M / 2
  function coping(points: Ring) {
    addSlab(curb, points, COURT_CURB_Y_M, COURT_CURB_Y_M + COURT_CURB_HEIGHT_M)
  }
  for (const [start, end] of gardens) coping(sector(PLAZA_INNER_M - halfCurb, PLAZA_INNER_M + halfCurb, start, end))
  addPromenadePlanter(curb, plants)
  for (const angle of [PLAZA_START_DEG, 0]) {
    coping(sector(PLAZA_INNER_M, PLAZA_OUTER_M, angle - 0.33, angle + 0.33))
  }

  addSlab(treads, sector(PLAZA_INNER_M - 0.04, upperLandingEnd, PLAZA_START_DEG, 0),
    COURT_STEP_TOP_Y_M - rise, COURT_STEP_TOP_Y_M, risers)
  for (let level = 0; level < COURT_TERRACE_COUNT; level++) {
    const inner = upperLandingEnd + level * flightRun
    const outer = inner + flightRun
    const topY = COURT_STEP_TOP_Y_M - level * RISERS_PER_FLIGHT * rise
    const landingY = topY - RISERS_PER_FLIGHT * rise
    const landingRadius = inner + (RISERS_PER_FLIGHT - 1) * COURT_TREAD_DEPTH_M
    // The landing spans both ends so the planted terraces can be approached from either stair.
    const end = level === COURT_TERRACE_COUNT - 1 ? PLAZA_OUTER_M : outer
    addSlab(treads, sector(landingRadius, end, PLAZA_START_DEG, 0),
      landingY - rise, landingY + (level === COURT_TERRACE_COUNT - 1 ? 0.015 : 0), risers)
    for (const [start, stop] of COURT_STAIR_SECTORS) {
      for (let step = 0; step < RISERS_PER_FLIGHT - 1; step++) {
        const r = inner + step * COURT_TREAD_DEPTH_M
        const y = topY - (step + 1) * rise
        addSlab(treads, sector(r, r + COURT_TREAD_DEPTH_M, start, stop), y - rise, y, risers)
      }
    }
    for (const [start, stop] of gardens) {
      const rimY = topY + 0.095
      addSlab(treads, sector(inner, landingRadius, start, stop), landingY, rimY, risers)
      const inside = sector(inner + 0.13, landingRadius - 0.13, start + 0.4, stop - 0.4)
      addSlab(plants, inside, rimY, rimY + 0.08)
      const length = (stop - start) * Math.PI / 180 * inner
      const count = Math.max(1, Math.floor(length / 1.8))
      for (let i = 0; i < count; i++) {
        const angle = start + (stop - start) * (i + 0.5) / count
        const [x, z] = polarPoint((inner + landingRadius) / 2, angle)
        const tree = level % 2 === 1 && (i + level) % 7 === 2
        shrubs.push({ x, z, y: rimY + 0.08, rotY: level * 0.83 + i * 2.4,
          scale: tree ? 0.54 : 0.29 + (i % 3) * 0.043, asset: tree ? 'hi' : 'lo' })
      }
    }
  }
  return { curb: finish(curb), treads: finish(treads), risers: finish(risers), plants: finish(plants), shrubs }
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
