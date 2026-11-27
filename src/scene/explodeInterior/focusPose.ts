import { listFloorSpecs } from '../../data/floors'
import { explodeOffset } from '../explode'
import { TOWER_OUTLINE_OVERVIEW } from '../shell/rings'

/**
 * 总览炸开后选中一层的取景。
 *
 * CameraRig 炸开时把 23 层整摞装进画面，眼点退到 650 m 以外：
 * 选中的那层只有十几个像素高，又被总览雾盖掉一半。
 * 这里把镜头收到选中层跟前，上下各带两层左右，楼板内胆和抽屉能看清。
 */

/** 眼点到塔楼平面中心的水平退距（米）。 */
export const FOCUS_REACH_M = 132
/** 眼点高出选中层中线多少（米）。俯角约 21°，能从层间 8 m 净空看进楼板。 */
export const FOCUS_RISE_M = 50
/** 西南侧看过去，和总览默认机位同一侧：[水平 x, 水平 z]。 */
const FOCUS_HEADING: readonly [number, number] = [-143, 162]
/** 画布比这更窄时按比例退远，塔楼面宽不出画。和 CameraRig 总览用同一个数。 */
const FOCUS_FULL_ASPECT = 1.55

/**
 * 炸开期间总览雾密度留下的比例。
 * 整摞取景视深约 650 m，原密度下雾量过半；留 45% 时约一成，楼层还分得清。
 */
export const EXPLODED_FOG_KEEP = 0.45

export interface FocusPose {
  eye: [number, number, number]
  target: [number, number, number]
}

function towerCentre(): [number, number] {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const [x, z] of TOWER_OUTLINE_OVERVIEW) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2]
}

/** 完全炸开时最高一层的顶面。注视点的上界要盖过它。 */
export function explodedStackTop(): number {
  const specs = listFloorSpecs()
  const last = specs[specs.length - 1]
  return last.elevation + last.height + explodeOffset(specs.length - 1, 1)
}

/** 不认识的楼层号返回 null。aspect 是画布宽高比。 */
export function explodedFocusPose(floorId: string, aspect: number): FocusPose | null {
  const specs = listFloorSpecs()
  // 和 explodeOffset 用同一个序号：B1 = 0，F1 = 1。
  const index = specs.findIndex((spec) => spec.id === floorId)
  if (index < 0) return null
  const spec = specs[index]
  const [cx, cz] = towerCentre()
  const y = spec.elevation + explodeOffset(index, 1) + spec.height / 2
  const scale = Math.max(1, FOCUS_FULL_ASPECT / Math.max(aspect, 0.1))
  const length = Math.hypot(FOCUS_HEADING[0], FOCUS_HEADING[1])
  const reach = (FOCUS_REACH_M * scale) / length
  return {
    eye: [cx + FOCUS_HEADING[0] * reach, y + FOCUS_RISE_M * scale, cz + FOCUS_HEADING[1] * reach],
    target: [cx, y, cz],
  }
}

/**
 * 炸开到 progress 时，这一层比原位抬高了多少（米）。
 * 从炸开的总览进层，楼层当拍落回原位；镜头跟着降这么多，这一层在画面上不动。
 */
export function explodedFloorLift(floorId: string, progress: number): number {
  const index = listFloorSpecs().findIndex((spec) => spec.id === floorId)
  if (index < 0) return 0
  return explodeOffset(index, Math.min(1, Math.max(0, progress)))
}

/** progress 0 收拢，1 炸开。收拢时就是原密度。 */
export function explodedFogDensity(base: number, progress: number): number {
  const t = Math.min(1, Math.max(0, progress))
  return base * (1 - (1 - EXPLODED_FOG_KEEP) * t)
}
