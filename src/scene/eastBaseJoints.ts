import { BoxGeometry, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { EAST_LOWER_TOP_M, eastLowerOutline } from './massing'

/**
 * 实拍 16：东立面下层南段是暖灰大板，不是无分格的整面实墙。
 * 这组接缝只贴在东向石材面，避开北侧已退后的格栅长廊。
 */
export const EAST_BASE_JOINT_NORTH_Z_M = 69.35
export const EAST_BASE_PANEL_TARGET_W_M = 4.75
export const EAST_BASE_PANEL_COURSE_H_M = 3.15
export const EAST_BASE_JOINT_W_M = 0.065
const EAST_BASE_JOINT_DEPTH_M = 0.035
const EAST_BASE_JOINT_EDGE_INSET_M = 0.28

export interface EastBasePanelLayout {
  faceX: number
  northZ: number
  southZ: number
  bottomY: number
  topY: number
  columns: number
  rows: number
}

export function eastBasePanelLayout(): EastBasePanelLayout {
  const lower = eastLowerOutline()
  // The surveyed east face is the long segment between the north-east and south-east corners.
  const faceX = (lower[1][0] + lower[2][0]) / 2
  const southZ = lower[2][1] - EAST_BASE_JOINT_EDGE_INSET_M
  const northZ = EAST_BASE_JOINT_NORTH_Z_M + EAST_BASE_JOINT_EDGE_INSET_M
  const bottomY = 0.24
  const topY = EAST_LOWER_TOP_M - 0.32
  const columns = Math.max(2, Math.round((southZ - northZ) / EAST_BASE_PANEL_TARGET_W_M))
  const rows = Math.max(2, Math.round((topY - bottomY) / EAST_BASE_PANEL_COURSE_H_M))
  return { faceX, northZ, southZ, bottomY, topY, columns, rows }
}

/** One merged late-loaded mesh keeps the large-panel joints to a single draw call. */
export function makeEastBasePanelJoints(layout = eastBasePanelLayout()): BufferGeometry {
  const { faceX, northZ, southZ, bottomY, topY, columns, rows } = layout
  const width = southZ - northZ
  const height = topY - bottomY
  const x = faceX + EAST_BASE_JOINT_DEPTH_M / 2 + 0.006
  const parts: BoxGeometry[] = []

  for (let column = 1; column < columns; column += 1) {
    const z = northZ + width * column / columns
    parts.push(
      new BoxGeometry(EAST_BASE_JOINT_DEPTH_M, height, EAST_BASE_JOINT_W_M)
        .translate(x, bottomY + height / 2, z),
    )
  }
  for (let row = 1; row < rows; row += 1) {
    const y = bottomY + height * row / rows
    parts.push(
      new BoxGeometry(EAST_BASE_JOINT_DEPTH_M, EAST_BASE_JOINT_W_M, width)
        .translate(x, y, northZ + width / 2),
    )
  }

  const merged = mergeGeometries(parts)
  parts.forEach((geometry) => geometry.dispose())
  if (!merged) throw new Error('东立面石材板缝为空')
  return merged
}
