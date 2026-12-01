import { useLoader } from '@react-three/fiber'
import { useLayoutEffect, useMemo } from 'react'
import { Mesh, MeshStandardMaterial } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { propNightEmissive } from '../../scene/props/emissive'
import { FinRow } from './Fins'
import { TOWER_PARAPET_TOP_M, TOWER_ROOF_M } from '../../data/levels'
import { insetRing, TOWER_OUTLINE_OVERVIEW, type Ring } from '../../scene/shell/rings'
import { eaveMaterial, finMaterial } from '../../scene/materials'
import { createRingBand } from '../../scene/shell/facade'
import { installMeshopt } from '../../scene/meshopt'
import { towerSeamMaterial } from '../../scene/towerSeam'
import { extrudeUp } from '../../scene/extrude'

const SIGN = `${import.meta.env.BASE_URL}models/roof-sign.glb`

const outline = TOWER_OUTLINE_OVERVIEW
const northZ = outline[2][1]
const northScreen: Ring = [outline[0], outline[1], outline[2], [outline[0][0], northZ]]
const southScreen: Ring = [outline[19], outline[5], ...outline.slice(6, 14), outline[18]]

const crownScreens = [
  { name: 'NorthTowerCrown', ring: northScreen, height: TOWER_PARAPET_TOP_M - TOWER_ROOF_M + 0.22, center: [0, -8] },
  { name: 'SouthTowerCrown', ring: southScreen, height: 3.85, center: [0, 8] },
] satisfies Array<{ name: string; ring: Ring; height: number; center: [number, number] }>

export function RoofSign({ night, position }: { night: boolean; position: [number, number, number] }) {
  const gltf = useLoader(GLTFLoader, SIGN, installMeshopt)
  const crown = useMemo(() => crownScreens.map(({ name, ring, height, center }) => {
    const topRail = createRingBand(ring, TOWER_ROOF_M + height + 0.04, 0.27, 0.38, 0.05, 'outer-top')
    const baseRail = createRingBand(ring, TOWER_ROOF_M + 0.22, 0.45, 0.44, 0.115)
    const rails = mergeGeometries([topRail, baseRail])
    topRail.dispose()
    baseRail.dispose()
    if (!rails) throw new Error('塔楼顶冠铝边为空')
    // 留出格栅进深。内侧设备围挡把顶部衬成暗面，格栅上方仍有通透的窄缝。
    const back = extrudeUp(insetRing(ring, 1.4), height - 0.22, [], 'top').translate(0, TOWER_ROOF_M, 0)
    back.clearGroups()
    return { name, height, center, rails, back, points: [...ring, ring[0]] }
  }), [])
  const sign = useMemo(() => gltf.scene.clone(true), [gltf])
  useLayoutEffect(() => {
    sign.traverse((child) => {
      const mesh = child as Mesh
      if (!mesh.isMesh) return
      const material = mesh.material as MeshStandardMaterial
      const tune = propNightEmissive(material.name, night)
      material.emissive.set(tune.color)
      material.emissiveIntensity = tune.intensity
    })
  }, [night, sign])
  return (
    <group name="TowerCrown">
      {crown.map(({ name, height, center, rails, back, points }) => (
        <group key={name} name={name}>
          <FinRow points={points} spacing={1.4} height={height}
            y={TOWER_ROOF_M + height / 2} depth={0.48} thickness={0.15} box
            outwardFrom={center} material={finMaterial} />
          <mesh geometry={back} material={towerSeamMaterial} />
          <mesh geometry={rails} material={eaveMaterial} />
        </group>
      ))}
      <primitive object={sign} position={position} />
    </group>
  )
}
