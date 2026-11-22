import { useLoader } from '@react-three/fiber'
import { useLayoutEffect, useMemo } from 'react'
import { Mesh, MeshStandardMaterial } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { propNightEmissive } from '../../scene/props/emissive'
import { FinRow } from './Fins'
import { TOWER_ROOF_M } from '../../data/levels'
import { TOWER_OUTLINE_OVERVIEW } from '../../scene/shell/rings'
import { finMaterial } from '../../scene/materials'
import { createRingBand } from '../../scene/shell/facade'
import { installMeshopt } from '../../scene/meshopt'

const SIGN = '/models/roof-sign.glb'

// The east elevation shows a taller screen on the south blade. Follow the
// measured south glass line and leave the north roof visible through the fins.
const screen: Array<[number, number]> = [
  [-31.3, -0.2], [30.2, -0.2], ...TOWER_OUTLINE_OVERVIEW.slice(6, 14), [-31.3, 17.1],
]
const closedScreen = [...screen, screen[0]]
const screenCenter: [number, number] = [0, 8]
const screenHeight = 3.4

export function RoofSign({ night, position }: { night: boolean; position: [number, number, number] }) {
  const gltf = useLoader(GLTFLoader, SIGN, installMeshopt)
  const cap = useMemo(() => createRingBand(screen, TOWER_ROOF_M + screenHeight, 0.23, 0.32, 0.06, 'outer-top'), [])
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
      <FinRow points={closedScreen} spacing={1.4} height={screenHeight}
        y={TOWER_ROOF_M + screenHeight / 2} depth={0.38} thickness={0.13} box outwardFrom={screenCenter} />
      <mesh geometry={cap} material={finMaterial} />
      <primitive object={sign} position={position} />
    </group>
  )
}
