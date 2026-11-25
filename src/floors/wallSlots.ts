import type { Slot } from '../scene/stage/layout'
import type { FloorPlan } from './types'

const opaqueKinds = new Set(['wall', 'core-wall', 'shaft-wall', 'stair-wall', 'toilet-partition'])
const cache = new WeakMap<FloorPlan, { opaqueWalls: Slot[]; glassWalls: Slot[] }>()

/** The live and prewarmed interiors use the same immutable CAD wall placements. */
export function floorWallSlots(plan: FloorPlan) {
  const cached = cache.get(plan)
  if (cached) return cached

  const opaqueWalls: Slot[] = []
  const glassWalls: Slot[] = []
  for (const { a, b, kind } of plan.walls) {
    const glass = kind === 'glass'
    if (!glass && !opaqueKinds.has(kind)) continue
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const length = Math.hypot(dx, dz)
    if (length < 0.12) continue
    const slots = glass ? glassWalls : opaqueWalls
    slots.push({
      x: (a[0] + b[0]) / 2,
      z: (a[1] + b[1]) / 2,
      rot: Math.atan2(-dz, dx),
      sx: length,
      sz: glass ? 0.05 : 0.12,
    })
  }
  const result = { opaqueWalls, glassWalls }
  cache.set(plan, result)
  return result
}
