import { useMemo } from 'react'
import {
  EAST_FACADE_CAP_BOTTOM_M,
  EAST_FACADE_FIN_BOTTOM_M,
  EAST_FACADE_FIN_DEPTH_M,
  EAST_FACADE_MID_BOTTOM_M,
  EAST_FACADE_MID_TOP_M,
  EAST_COARSE_BAY_M,
  eastFacadeInward,
  eastFacadeLine,
} from '../../scene/eastFacadeBands'
import { makeEastWindowHeads } from '../../scene/eastWindowHeads'
import { makeEastBasePanelJoints } from '../../scene/eastBaseJoints'
import { EAST_FACE_X, EAST_NORTH_Z, EAST_SOUTH_WALL_Z } from '../../scene/shell/rings'
import { baseMaterial, curtainMaterial, finMaterial, jointMaterial, revealMaterial } from '../../scene/materials'
import { FinRow } from './Fins'

// 图 06 和实拍 16 的下部格栅紧贴悬挑底下，左侧仍露出石材墙。
const gallerySouthZ = 69
const galleryTop = 18.65
const galleryBottom = 5.55
const galleryCenterZ = (gallerySouthZ + EAST_NORTH_Z) / 2
const galleryLength = gallerySouthZ - EAST_NORTH_Z
const galleryLine: Array<[number, number]> = [[EAST_FACE_X, gallerySouthZ], [EAST_FACE_X, EAST_NORTH_Z]]
// FinRow 的首根位于半跨。中段窗框与 lo 模型上段的整跨轴线对应。
const middleLine: Array<[number, number]> = [
  [EAST_FACE_X, EAST_SOUTH_WALL_Z - EAST_COARSE_BAY_M / 2],
  [EAST_FACE_X, EAST_NORTH_Z + EAST_COARSE_BAY_M / 2],
]

/** T140：上段密肋。由 EastGrille 在 __twinReady + 首帧 + 2600ms 之后才 import，不进 hardGate。 */
export function EastUpperGrilleFins({ coarse }: { coarse: boolean }) {
  const points = useMemo(() => eastFacadeLine(), [])
  const inward = useMemo(() => eastFacadeInward(), [])
  const y = (EAST_FACADE_FIN_BOTTOM_M + EAST_FACADE_CAP_BOTTOM_M) / 2
  const height = EAST_FACADE_CAP_BOTTOM_M - EAST_FACADE_FIN_BOTTOM_M
  const middleY = (EAST_FACADE_MID_TOP_M + EAST_FACADE_MID_BOTTOM_M) / 2
  const galleryY = (galleryTop + galleryBottom) / 2
  const galleryHeight = galleryTop - galleryBottom
  const windowHeads = useMemo(makeEastWindowHeads, [])
  const basePanelJoints = useMemo(() => makeEastBasePanelJoints(), [])
  return (
    <group name="EastUpperGrilleFins">
      {coarse && (
        <>
          <FinRow
            points={points}
            spacing={EAST_COARSE_BAY_M}
            box
            thickness={0.2}
            y={y}
            height={height}
            depth={EAST_FACADE_FIN_DEPTH_M}
            outwardFrom={inward}
          />
          <FinRow
            points={middleLine}
            spacing={EAST_COARSE_BAY_M}
            y={middleY}
            height={EAST_FACADE_MID_TOP_M - EAST_FACADE_MID_BOTTOM_M}
            material={baseMaterial}
            depth={0.3}
            thickness={0.15}
            box
            outwardFrom={inward}
          />
        </>
      )}
      <mesh name="EastFacadeTransom" geometry={windowHeads} material={revealMaterial} />
      <group name="EastRecessedGallery">
        <mesh position={[EAST_FACE_X - 0.43, galleryY, galleryCenterZ]} material={curtainMaterial}>
          <boxGeometry args={[0.1, galleryHeight, galleryLength]} />
        </mesh>
        <FinRow
          points={galleryLine}
          spacing={0.9}
          y={galleryY}
          height={galleryHeight}
          depth={0.52}
          thickness={0.14}
          material={finMaterial}
          box
          outwardFrom={inward}
        />
        <mesh position={[EAST_FACE_X - 0.13, galleryTop + 0.16, galleryCenterZ]} material={baseMaterial}>
          <boxGeometry args={[0.87, 0.32, galleryLength]} />
        </mesh>
        <mesh position={[EAST_FACE_X - 0.13, galleryBottom - 0.18, galleryCenterZ]} material={jointMaterial}>
          <boxGeometry args={[0.87, 0.36, galleryLength]} />
        </mesh>
      </group>
      <mesh
        name="EastBaseStoneJoints"
        geometry={basePanelJoints}
        material={baseMaterial}
        receiveShadow
      />
    </group>
  )
}

export default EastUpperGrilleFins
