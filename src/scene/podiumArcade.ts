import { MeshStandardMaterial } from 'three'
import { SOUTH_LOBBY_EAST, SOUTH_LOBBY_WEST, finsAlong, podiumFocus, podiumFrontArc, podiumOutline, type FinPoint } from './massing'

/** 下层架空净高。须明显低于裙房通高，给上段 T144 密肋留出可读高度。 */
export const PODIUM_ARCADE_HEIGHT_M = 5.8
/** 下层玻璃相对原外弧向内退后，总览 / p2f003 能读出挑檐下的长廊。 */
export const PODIUM_ARCADE_RECESS_M = 3.6
/** 沿弧廊的柱距。宽于密肋，对照实拍是疏柱而不是第二排密肋。 */
export const PODIUM_ARCADE_COLUMN_SPACING_M = 7.2
export const PODIUM_ARCADE_COLUMN_W_M = 0.8
export const PODIUM_ARCADE_COLUMN_DEPTH_M = 0.8
/** 柱中心从原外弧向内收，落在上段挑檐下。 */
export const PODIUM_ARCADE_COLUMN_INSET_M = 0.55
export const PODIUM_ARCADE_GLASS_T_M = 0.18

/** 弧廊柱专用浅石材，不改共享 stoneMaterial。 */
export const podiumArcadeColumnMaterial = new MeshStandardMaterial({
  name: '裙房弧廊柱',
  color: '#c8c3ba',
  roughness: 0.78,
  metalness: 0.04,
  envMapIntensity: 0.18,
})

/** Use the local wall normal. A pull towards the footprint centre closes the
 * covered walkway at each tangency and can even push glass into the plaza. */
function recessedArc(recess: number): Array<[number, number]> {
  const arc = podiumFrontArc()
  return arc.map(([x, z], i) => {
    // F01 ends at the back of the entrance; the upper arcade carries on over the passage.
    if (i === 0) return [SOUTH_LOBBY_WEST[0] + recess - PODIUM_ARCADE_RECESS_M, SOUTH_LOBBY_WEST[1]]
    const before = arc[Math.max(0, i - 1)]
    const after = arc[Math.min(arc.length - 1, i + 1)]
    const dx = after[0] - before[0]
    const dz = after[1] - before[1]
    const length = Math.hypot(dx, dz)
    return [x - recess * dz / length, z + recess * dx / length]
  })
}

export function podiumLowerOutline(recess = PODIUM_ARCADE_RECESS_M): Array<[number, number]> {
  const arc = recessedArc(recess)
  const rear = podiumOutline().slice(arc.length)
  rear[rear.length - 1] = [rear[rear.length - 1][0], SOUTH_LOBBY_WEST[1]]
  return [...arc, ...rear]
}

export function podiumArcadeGlassOutline(recess = PODIUM_ARCADE_RECESS_M): Array<[number, number]> {
  return [...recessedArc(recess - 0.04), ...recessedArc(recess + PODIUM_ARCADE_GLASS_T_M).reverse()]
}

/** Footprint of the deep spandrel, cut back at the F01 lobby. The terminal bay
 * spans over the higher canopy soffit while the rest of the arcade stays at 5.8 m. */
export function podiumSpandrelOutline(outline: Array<[number, number]>): Array<[number, number]> {
  const limitZ = SOUTH_LOBBY_EAST[1]
  const clipped: Array<[number, number]> = []
  let prev = outline[outline.length - 1]
  for (const point of outline) {
    if ((prev[1] <= limitZ) !== (point[1] <= limitZ)) {
      const t = (limitZ - prev[1]) / (point[1] - prev[1])
      clipped.push([prev[0] + t * (point[0] - prev[0]), limitZ])
    }
    if (point[1] <= limitZ) clipped.push(point)
    prev = point
  }
  return clipped
}

/** 沿原外弧布柱，中心向内收到挑檐下。 */
export function podiumArcadeColumns(): FinPoint[] {
  return finsAlong(podiumFrontArc(), PODIUM_ARCADE_COLUMN_SPACING_M, podiumFocus(), -PODIUM_ARCADE_COLUMN_INSET_M)
}
