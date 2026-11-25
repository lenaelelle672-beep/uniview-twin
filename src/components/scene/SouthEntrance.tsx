import { useLayoutEffect, useMemo, useRef } from 'react'
import { InstancedMesh, MeshStandardMaterial } from 'three'
import { baseMaterial, finMaterial, revealMaterial, solidMaterial, stoneMaterial } from '../../scene/materials'
import {
  buildSouthEntranceStoneGeometry,
  southCanopySoffitPanelGeometry,
  southCanopySoffitStripGeometry,
  southCanopySoffitStripMatrices,
  southEntranceGlassGeometry,
  southEntranceFrames,
  southEntrancePanelJoints,
  southScreenGeometry,
  southEntranceWindowGeometry,
} from '../../scene/southEntrance'

const lobbyGlazing = new MeshStandardMaterial({ color: '#b5a697', metalness: 0.28, roughness: 0.33 })
const upperGlazing = new MeshStandardMaterial({ vertexColors: true, metalness: 0.48, roughness: 0.23 })

/**
 * T139：南入口厚石材雨棚、线脚吊顶与浅台阶。
 * 由 EastBlock 懒挂，不进 hardGate；石材贴图仍走已有 stn 晚赋图。
 */
export function SouthEntrance({ model = false }: { model?: boolean }) {
  const stone = useMemo(() => buildSouthEntranceStoneGeometry(), [])
  const soffit = useMemo(() => southCanopySoffitPanelGeometry(), [])
  const glass = useMemo(() => southEntranceGlassGeometry(), [])
  const windowPane = useMemo(() => southEntranceWindowGeometry(), [])
  const screen = useMemo(() => southScreenGeometry(), [])
  const frames = useMemo(() => southEntranceFrames(), [])
  const panels = useMemo(() => southEntrancePanelJoints(), [])
  const stripGeometry = useMemo(() => southCanopySoffitStripGeometry(), [])
  const stripMatrices = useMemo(() => southCanopySoffitStripMatrices(), [])
  const stripsRef = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    const mesh = stripsRef.current
    if (!mesh) return
    stripMatrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix))
    mesh.count = stripMatrices.length
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [stripMatrices])

  const skin = model ? solidMaterial : stoneMaterial

  return (
    <group name="SouthEntrance">
      <mesh name="SouthEntranceStone" geometry={stone} material={skin} castShadow receiveShadow />
      <mesh name="SouthCanopySoffit" geometry={soffit} material={model ? solidMaterial : baseMaterial} receiveShadow />
      <mesh name="SouthEntranceGlass" geometry={glass} material={model ? solidMaterial : lobbyGlazing} receiveShadow />
      <mesh name="SouthEntranceWindow" geometry={windowPane} material={model ? solidMaterial : upperGlazing} receiveShadow />
      <mesh name="SouthEntranceLouvres" geometry={screen} material={model ? solidMaterial : revealMaterial} receiveShadow />
      <mesh name="SouthEntranceMullions" geometry={frames} material={model ? solidMaterial : revealMaterial} receiveShadow />
      {!model && <mesh name="SouthStoneJoints" geometry={panels} material={baseMaterial} receiveShadow />}
      {stripMatrices.length > 0 ? (
        <instancedMesh
          name="SouthCanopySoffitStrips"
          ref={stripsRef}
          args={[stripGeometry, model ? solidMaterial : finMaterial, stripMatrices.length]}
          frustumCulled={false}
        />
      ) : null}
    </group>
  )
}

export default SouthEntrance
