import {
  CURVED_RND_ROOF_M,
  EAST_GRILLE_BOTTOM_M,
  EAST_GRILLE_TOP_M,
  EAST_PARAPET_TOP_M,
  eastFloorBandLevels,
} from '../data/levels'
import { pageRingToWorld, plazaPage, podiumFrontPage, podiumPage } from './plan'
import { pageToWorld } from './scale'
import { EAST_CANTILEVER_M } from './siteGeometry'
import {
  EAST_FACE_X,
  EAST_GRILLE_ROT_Y,
  EAST_NORTH_Z,
  EAST_SOUTH_GLASS_Z,
  EAST_SOUTH_LENGTH_M,
  EAST_SOUTH_WALL_Z,
  EAST_WALL_LENGTH_M,
  eastBlockOutline,
  insetRing,
} from './shell/rings'

export { EAST_CANTILEVER_M }
export const EAST_ROOF_M = EAST_PARAPET_TOP_M
export const PODIUM_HEIGHT_M = CURVED_RND_ROOF_M
export const EAST_LOWER_TOP_M = EAST_GRILLE_BOTTOM_M
export const SOUTH_CANOPY_SOFFIT_H_M = 7.8

export function courtyardHole(): Array<[number, number]> {
  return pageRingToWorld(plazaPage())
}

/** 裙楼朝向广场的凹弧，fins 沿这条外墙。 */
export function podiumFrontArc(): Array<[number, number]> {
  // F03 shellOutline continues on tangents from the surveyed arc to both end bays.
  return [[41.7, 107.4], ...pageRingToWorld(podiumFrontPage()), [-25.21, 25.24]]
}

export function podiumOutline(): Array<[number, number]> {
  const rear = pageRingToWorld(podiumPage()).slice(podiumFrontPage().length)
  return [...podiumFrontArc(), [-25.3, 17.15], ...rear, [55.8, 107.4]]
}

export function podiumFocus(): [number, number] {
  // A point on the building side of both tangent returns and the entire concave arc.
  return [70, 0]
}

/** 消防车道靠近楼的那条细线。对侧细线在 y=1784.719，宽度 7.01 m。 */
const FIRE_LANE_NORTH_PAGE_Y = 1726.519531
const EAST_SKIN_PAGE_X = 2451.1210938

export interface EastWall {
  /** 外皮细线的世界 x。 */
  faceX: number
  /** 南北向墙长。 */
  length: number
  /** 南墙玻璃线长度。 */
  southLength: number
  /** 车道北缘。世界 +Z 向南。 */
  laneNorthZ: number
  northZ: number
  southWallZ: number
  southGlassZ: number
}

export function eastWall(): EastWall {
  return {
    faceX: EAST_FACE_X,
    length: EAST_WALL_LENGTH_M,
    southLength: EAST_SOUTH_LENGTH_M,
    laneNorthZ: pageToWorld(EAST_SKIN_PAGE_X, FIRE_LANE_NORTH_PAGE_Y)[1],
    northZ: EAST_NORTH_Z,
    southWallZ: EAST_SOUTH_WALL_Z,
    southGlassZ: EAST_SOUTH_GLASS_Z,
  }
}

/** 上层东缘内收，把外皮让给格栅，不平移挂点。 */
export const EAST_UPPER_EAST_INSET_M = 0.6

export function eastUpperOutline(): Array<[number, number]> {
  const ring = eastBlockOutline().map(([x, z]): [number, number] =>
    x > EAST_FACE_X - 0.25 ? [x - EAST_UPPER_EAST_INSET_M, z] : [x, z],
  )
  // The two sides of the connecting gallery are visible in the surveyed F08 outline.
  return [...ring, [30, 9.8], [30, 4.5], [50, 18]]
}

/** 下层东/北/西退 1.2 m 让格栅；南缘再收 EAST_CANTILEVER_M。 */
export function eastLowerOutline(): Array<[number, number]> {
  const ring = eastBlockOutline()
  // 南缘原 z≈110–112，阈值 80 只打到南侧，相对上层退 EAST_CANTILEVER_M。
  return insetRing(ring, 1.2).map((p, i) =>
    ring[i][1] > 80 ? [p[0], ring[i][1] - EAST_CANTILEVER_M] : p,
  )
}

// Endpoints of the recessed south lobby traced from the simplified F01 shell.
export const SOUTH_LOBBY_WEST: [number, number] = [49, 99.2]
export const SOUTH_LOBBY_EAST: [number, number] = [62.3, 98.5]
export const SOUTH_LOBBY_SLOPE = (SOUTH_LOBBY_EAST[1] - SOUTH_LOBBY_WEST[1]) / (SOUTH_LOBBY_EAST[0] - SOUTH_LOBBY_WEST[0])
// The dark return between the entrance surround and the south stone wall (photos 11 and 17).
export const SOUTH_SCREEN_EAST_X = 70
export const SOUTH_SCREEN_RECESS_M = 1.2
export function eastBaseOutline(): Array<[number, number]> {
  const lower = eastLowerOutline()
  const southZ = lower[3][1]
  const screenZ = southZ - SOUTH_SCREEN_RECESS_M
  return [
    ...lower.slice(0, 4), [SOUTH_SCREEN_EAST_X, southZ], [SOUTH_SCREEN_EAST_X, screenZ],
    [SOUTH_LOBBY_EAST[0], screenZ], SOUTH_LOBBY_EAST, SOUTH_LOBBY_WEST, [49, 69], ...lower.slice(6),
  ]
}

/** 南缘 4 m 悬挑底面，给东向 / photo1 读出底空。 */
export function eastCantileverSoffitOutline(): Array<[number, number]> {
  const upper = eastUpperOutline()
  const lower = eastLowerOutline()
  const southUpper = upper.filter(([, z]) => z > 80)
  const southLower = lower.filter(([, z]) => z > 80)
  if (southUpper.length < 2 || southLower.length < 2) return []
  return [...southUpper, ...southLower.slice().reverse()]
}

/** 底空顶板厚度。要在东向 / photo1 读出檐下体积，不只是一条细边。 */
export const EAST_CANTILEVER_SOFFIT_T_M = 0.7
const UNDER_CROFT_BACK_T_M = 0.08
const RIB_SPACING_M = 5
const RIB_MARGIN_M = 3

/** 下层南墙朝向底空的暗面，沿下层南缘略向南贴一层。 */
export function eastCantileverUndercroftBackOutline(): Array<[number, number]> {
  const lower = eastLowerOutline()
  const south: Array<[number, number]> = [lower[3], [SOUTH_SCREEN_EAST_X, lower[3][1]]]
  const inner = south.map(([x, z]) => [x, z + UNDER_CROFT_BACK_T_M] as [number, number])
  return [...south, ...inner.slice().reverse()]
}

/** 沿南缘直墙布置的顶板肋，X 坐标。 */
export function eastCantileverRibXs(): number[] {
  const upper = eastUpperOutline()
  const south = upper.filter(([, z]) => z > 111.5).map(([x]) => x)
  if (south.length < 2) return []
  const x0 = Math.min(...south) + RIB_MARGIN_M
  const x1 = Math.max(...south) - RIB_MARGIN_M
  const xs: number[] = []
  for (let x = x0; x <= x1 + 1e-6; x += RIB_SPACING_M) xs.push(x)
  return xs
}

/** 底空内可见立柱（靠近南开口，对照实拍可步行感）。 */
export function eastCantileverColumnPositions(): Array<[number, number]> {
  const upper = eastUpperOutline()
  const lower = eastLowerOutline()
  const uSouth = Math.max(...upper.map(([, z]) => z))
  const lSouth = Math.max(...lower.map(([, z]) => z))
  const z = uSouth - 1.2
  if (z <= lSouth) return []
  const south = upper.filter(([, zz]) => zz > 111.5).map(([x]) => x)
  if (south.length < 2) return []
  // At the lobby these columns fall inside the masonry jambs, clear of the doorway.
  const westPier = Math.min(...south) + 0.8
  const eastPier = SOUTH_LOBBY_EAST[0] + 1.6
  const end = Math.max(...south) - 6
  return [westPier, eastPier, (eastPier + end) / 2, end].map(x => [x, z])
}

export interface EastGrilleMount {
  length: number
  height: number
  position: [number, number, number]
  rotation: [number, number, number]
}

/**
 * 格栅 v4 挂点。原点在外皮南端、标高 ±0.00。
 * 局部 +X 沿墙向北，+Z 朝东，+Y 向上。按挂点放，不按包围盒。
 */
export function eastGrilleMount(): EastGrilleMount {
  return {
    length: EAST_WALL_LENGTH_M,
    height: EAST_GRILLE_TOP_M,
    position: [EAST_FACE_X, 0, EAST_SOUTH_WALL_Z],
    rotation: [0, EAST_GRILLE_ROT_Y, 0],
  }
}

/** 6F～8F 西面弧墙，给翅片用。 */
export function eastWestArc(): Array<[number, number]> {
  // End at the gallery where the F08 curtain wall meets the tower.
  return eastUpperOutline().slice(4, -2)
}

export { eastFloorBandLevels }

export interface FinPoint {
  x: number
  z: number
  rotY: number
}

/** 沿折线外侧布垂直 fins。outwardFrom 用来判断法线朝外。 */
export function outset(points: Array<[number, number]>, amount: number, from: [number, number]): Array<[number, number]> {
  return points.map(([x, z]) => {
    const dx = x - from[0]
    const dz = z - from[1]
    const len = Math.hypot(dx, dz) || 1
    return [x + (dx / len) * amount, z + (dz / len) * amount]
  })
}

export function finsAlong(
  points: Array<[number, number]>,
  spacing: number,
  outwardFrom: [number, number] | 1 | -1,
  stickOut: number,
): FinPoint[] {
  const fins: FinPoint[] = []
  let carried = spacing * 0.5
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const len = Math.hypot(dx, dz)
    if (len < 1e-3) continue
    const tx = dx / len
    const tz = dz / len
    let nx = tz
    let nz = -tx
    const mx = (a[0] + b[0]) / 2
    const mz = (a[1] + b[1]) / 2
    // A split closed ring keeps its winding; open rows use a reference point.
    const side = typeof outwardFrom === 'number' ? outwardFrom : nx * (mx - outwardFrom[0]) + nz * (mz - outwardFrom[1])
    if (side < 0) {
      nx = -nx
      nz = -nz
    }
    let dist = carried
    while (dist <= len) {
      const x = a[0] + tx * dist
      const z = a[1] + tz * dist
      fins.push({
        x: x + nx * stickOut,
        z: z + nz * stickOut,
        rotY: Math.atan2(nx, nz),
      })
      dist += spacing
    }
    carried = dist - len
  }
  return fins
}
