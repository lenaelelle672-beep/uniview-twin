import { BoxGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  EAST_COARSE_BAY_M,
  EAST_FACADE_CAP_BOTTOM_M,
  EAST_FACADE_FIN_BOTTOM_M,
  EAST_FACADE_MID_BOTTOM_M,
  EAST_FACADE_MID_TOP_M,
} from './eastFacadeBands'
import { EAST_FACE_X, EAST_SOUTH_WALL_Z, EAST_WALL_LENGTH_M } from './shell/rings'

/** 图 06、实拍 16 的窗横档：中段每三跨一组，上段同轴的窄窗分两排。 */
export function makeEastWindowHeads() {
  const middleY = (EAST_FACADE_MID_TOP_M + EAST_FACADE_MID_BOTTOM_M) / 2
  const upperHeight = EAST_FACADE_CAP_BOTTOM_M - EAST_FACADE_FIN_BOTTOM_M
  const upperBay = EAST_COARSE_BAY_M / 2
  const parts: BoxGeometry[] = []
  function bar(x: number, y: number, z: number, height: number, width: number) {
    parts.push(new BoxGeometry(0.08, height, width).translate(x, y, z))
  }
  bar(EAST_FACE_X - 0.43, middleY, EAST_SOUTH_WALL_Z - EAST_WALL_LENGTH_M / 2, 0.085, EAST_WALL_LENGTH_M)
  for (let bay = 2; bay < 38; bay += 3) {
    const edge = EAST_SOUTH_WALL_Z - bay * EAST_COARSE_BAY_M
    bar(EAST_FACE_X - 0.40, middleY, edge - upperBay, 0.42, EAST_COARSE_BAY_M - 0.16)
    for (const fraction of [0.32, 0.62]) {
      bar(EAST_FACE_X - 0.045, EAST_FACADE_FIN_BOTTOM_M + fraction * upperHeight,
        edge - upperBay / 2, 0.38, upperBay - 0.16)
    }
  }
  const heads = mergeGeometries(parts)
  parts.forEach(part => part.dispose())
  if (!heads) throw new Error('东立面窗横档为空')
  return heads
}
