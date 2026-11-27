import { useLayoutEffect, useMemo, useRef } from 'react'
import { InstancedMesh, MeshStandardMaterial } from 'three'
import { revealMaterial, solidMaterial, stoneMaterial } from '../../scene/materials'
import { useTwinStore } from '../../store/store'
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
const canopySoffitMetal = new MeshStandardMaterial({ color: '#bcbec2', metalness: 0.38, roughness: 0.36, envMapIntensity: 0.45 })
const canopyLightStripMat = new MeshStandardMaterial({ color: '#c4cad2', metalness: 0.32, roughness: 0.4 })
const stoneGroutMaterial = new MeshStandardMaterial({
  color: '#5a5753',
  roughness: 0.92,
  metalness: 0.02,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -2,
})

/**
 * T139：南入口厚石材雨棚、线脚吊顶与浅台阶。
 * 由 EastBlock 懒挂，不进 hardGate；石材贴图仍走已有 stn 晚赋图。
 */
export function SouthEntrance({ model = false }: { model?: boolean }) {
  const night = useTwinStore((state) => state.dayNight === 'night')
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
    // 实拍 17：南入口雨棚底面 16 条平行线脚灯槽在夜间发出柔和暖白洗墙光，大堂玻璃透出门厅暖光
    canopyLightStripMat.emissive.set(night && !model ? '#ffe4b8' : '#000000')
    canopyLightStripMat.emissiveIntensity = night && !model ? 1.45 : 0
    lobbyGlazing.emissive.set(night && !model ? '#ffd394' : '#000000')
    lobbyGlazing.emissiveIntensity = night && !model ? 0.72 : 0
  }, [model, night])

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
      <mesh name="SouthCanopySoffit" geometry={soffit} material={model ? solidMaterial : canopySoffitMetal} receiveShadow />
      <mesh name="SouthEntranceGlass" geometry={glass} material={model ? solidMaterial : lobbyGlazing} receiveShadow />
      <mesh name="SouthEntranceWindow" geometry={windowPane} material={model ? solidMaterial : upperGlazing} receiveShadow />
      <mesh name="SouthEntranceLouvres" geometry={screen} material={model ? solidMaterial : revealMaterial} receiveShadow />
      <mesh name="SouthEntranceMullions" geometry={frames} material={model ? solidMaterial : revealMaterial} receiveShadow />
      {!model && <mesh name="SouthStoneJoints" geometry={panels} material={stoneGroutMaterial} receiveShadow />}
      {stripMatrices.length > 0 ? (
        <instancedMesh
          name="SouthCanopySoffitStrips"
          ref={stripsRef}
          args={[stripGeometry, model ? solidMaterial : canopyLightStripMat, stripMatrices.length]}
          frustumCulled={false}
        />
      ) : null}
    </group>
  )
}

export default SouthEntrance
