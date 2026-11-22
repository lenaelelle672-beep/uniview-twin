import { useMemo } from 'react'
import {
  EAST_FACADE_CAP_BOTTOM_M,
  EAST_FACADE_FIN_BOTTOM_M,
  EAST_FACADE_FIN_DEPTH_M,
  EAST_FACADE_MID_BOTTOM_M,
  EAST_FACADE_MID_TOP_M,
  EAST_FACADE_FIN_SPACING_M,
  eastFacadeInward,
  eastFacadeLine,
} from '../../scene/eastFacadeBands'
import { EAST_FACE_X, EAST_NORTH_Z } from '../../scene/shell/rings'
import { curtainMaterial, jointMaterial } from '../../scene/materials'
import { FinRow } from './Fins'

// The north portion of the podium on the east elevation has a recessed
// glazed gallery below the projecting upper storeys (elevation 06, photo 16).
const gallerySouthZ = 69
const galleryLine: Array<[number, number]> = [[EAST_FACE_X, gallerySouthZ], [EAST_FACE_X, EAST_NORTH_Z]]
const galleryHeight = 8.6
const galleryY = 8.4

/** T140：上段密肋。由 EastGrille 在 __twinReady + 首帧 + 2600ms 之后才 import，不进 hardGate。 */
export function EastUpperGrilleFins() {
  const points = useMemo(() => eastFacadeLine(), [])
  const inward = useMemo(() => eastFacadeInward(), [])
  const y = (EAST_FACADE_FIN_BOTTOM_M + EAST_FACADE_CAP_BOTTOM_M) / 2
  const height = EAST_FACADE_CAP_BOTTOM_M - EAST_FACADE_FIN_BOTTOM_M
  return (
    <group name="EastUpperGrilleFins">
      <FinRow
        points={points}
        spacing={EAST_FACADE_FIN_SPACING_M}
        box
        thickness={0.12}
        y={y}
        height={height}
        depth={EAST_FACADE_FIN_DEPTH_M}
        outwardFrom={inward}
      />
      <FinRow points={points} spacing={3.2} y={(EAST_FACADE_MID_TOP_M + EAST_FACADE_MID_BOTTOM_M) / 2}
        height={EAST_FACADE_MID_TOP_M - EAST_FACADE_MID_BOTTOM_M} material={jointMaterial} depth={0.52} thickness={0.22}
        box outwardFrom={inward} />
      <mesh position={[EAST_FACE_X - 0.14, galleryY, (gallerySouthZ + EAST_NORTH_Z) / 2]} material={curtainMaterial}>
        <boxGeometry args={[0.1, galleryHeight, gallerySouthZ - EAST_NORTH_Z]} />
      </mesh>
      <FinRow points={galleryLine} spacing={0.9} y={galleryY} height={galleryHeight}
        depth={0.36} thickness={0.09} box outwardFrom={inward} />
    </group>
  )
}

export default EastUpperGrilleFins
