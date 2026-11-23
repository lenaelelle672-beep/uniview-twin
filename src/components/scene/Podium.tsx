import { useLayoutEffect, useMemo, useRef } from 'react'
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, InstancedMesh, Object3D, ShapeUtils, Vector2 } from 'three'
import { COURT_DEPTH_M } from '../../scene/siteGeometry'
import { plazaOuterPage } from '../../scene/plan'
import { extrudeUp } from '../../scene/extrude'
import { courtyardHole, outset, podiumFrontArc, podiumFocus, podiumOutline, PODIUM_HEIGHT_M, SOUTH_CANOPY_SOFFIT_H_M } from '../../scene/massing'
import { courtWallMaterial, curtainMaterial, eaveMaterial, solidMaterial } from '../../scene/materials'
import { FinRow } from './Fins'
import { PODIUM_ARC_FIN_DEPTH_M, PODIUM_ARC_FIN_SPACING_M, PODIUM_ARC_FIN_THICKNESS_M, podiumArcFinMaterial } from '../../scene/podiumArcFins'
import {
  PODIUM_ARCADE_COLUMN_DEPTH_M,
  PODIUM_ARCADE_COLUMN_W_M,
  PODIUM_ARCADE_HEIGHT_M,
  podiumArcadeColumnMaterial,
  podiumArcadeColumns,
  podiumArcadeGlassOutline,
  podiumLowerOutline,
  podiumSpandrelOutline,
} from '../../scene/podiumArcade'

function makeBasin() {
  const ring = courtyardHole()
  const bottom = -COURT_DEPTH_M
  const top = 0.14
  const stone: number[] = []
  const glass: number[] = []
  function wall(target: number[], [x, z]: [number, number], [xx, zz]: [number, number], low: number, high: number) {
    target.push(x, low, z, xx, low, zz, xx, high, zz, x, low, z, xx, high, zz, x, high, z)
  }
  const outerSegments = plazaOuterPage().length - 1
  ring.forEach((start, i) => {
    const end = ring[(i + 1) % ring.length]
    if (i >= outerSegments) {
      wall(stone, start, end, bottom, top)
      return
    }
    // B1 faces the sunken court below the promenade. Its lintel and piers
    // follow the surveyed building-side arc, leaving the lower landing clear.
    const pierWidthRatio = i % 3 === 0 ? 0.22 : 0.025
    const jamb: [number, number] = [
      start[0] + (end[0] - start[0]) * pierWidthRatio,
      start[1] + (end[1] - start[1]) * pierWidthRatio,
    ]
    wall(stone, start, jamb, bottom, top)
    wall(stone, jamb, end, -1.05, top)
    wall(glass, jamb, end, bottom, -1.05)
  })
  // A fan from the centroid crosses the void on the concave park side.
  const faces = ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, -z)), [])
  for (const face of faces) {
    for (const i of face) stone.push(ring[i][0], bottom, ring[i][1])
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([...stone, ...glass], 3))
  geometry.addGroup(0, stone.length / 3, 0)
  geometry.addGroup(stone.length / 3, glass.length / 3, 1)
  geometry.computeVertexNormals()
  return geometry
}

function ArcadeColumns({ height }: { height: number }) {
  const columns = useMemo(() => podiumArcadeColumns(), [])
  const geometry = useMemo(
    () => new BoxGeometry(PODIUM_ARCADE_COLUMN_W_M, height, PODIUM_ARCADE_COLUMN_DEPTH_M),
    [height],
  )
  const ref = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const dummy = new Object3D()
    const y = height / 2
    columns.forEach((column, index) => {
      dummy.position.set(column.x, y, column.z)
      dummy.rotation.set(0, column.rotY, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      mesh.setMatrixAt(index, dummy.matrix)
    })
    mesh.count = columns.length
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [columns, height])

  if (columns.length === 0) return null
  return (
    <instancedMesh
      name="PodiumArcadeColumns"
      ref={ref}
      args={[geometry, podiumArcadeColumnMaterial, columns.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
    />
  )
}

export function Podium({ model }: { model: boolean }) {
  const outline = useMemo(() => podiumOutline(), [])
  const focus = useMemo(() => podiumFocus(), [])
  const arcadeTop = PODIUM_ARCADE_HEIGHT_M
  const upperHeight = PODIUM_HEIGHT_M - arcadeTop
  const shell = useMemo(() => {
    // Retain the extrusion's cap and wall groups for the soffit and glazing.
    const shell = extrudeUp(outline, PODIUM_HEIGHT_M - SOUTH_CANOPY_SOFFIT_H_M, [], 'both')
    shell.translate(0, SOUTH_CANOPY_SOFFIT_H_M, 0)
    return shell
  }, [outline])
  const spandrel = useMemo(() => {
    const ring = podiumSpandrelOutline(outline)
    const body = extrudeUp(ring, SOUTH_CANOPY_SOFFIT_H_M - arcadeTop, [], 'both')
    return body.translate(0, arcadeTop, 0)
  }, [outline, arcadeTop])
  const lower = useMemo(() => extrudeUp(podiumLowerOutline(), arcadeTop, [], 'both'), [arcadeTop])
  const glass = useMemo(() => extrudeUp(podiumArcadeGlassOutline(), arcadeTop, [], 'top'), [arcadeTop])
  const band = useMemo(() => extrudeUp(outset(outline, 1, focus), 1.5, [], 'both'), [focus, outline])
  const basin = useMemo(() => makeBasin(), [])
  const arc = useMemo(() => podiumFrontArc(), [])
  const materials = model ? [solidMaterial, solidMaterial] : [solidMaterial, curtainMaterial]
  const glassMaterial = model ? solidMaterial : curtainMaterial

  return (
    <group name="Podium">
      <mesh geometry={shell} material={materials} castShadow receiveShadow />
      <mesh geometry={spandrel} material={materials} castShadow receiveShadow />
      <mesh
        name="PodiumArcadeLower"
        geometry={lower}
        material={materials}
        castShadow
        receiveShadow
      />
      <mesh
        name="PodiumArcadeGlass"
        geometry={glass}
        material={glassMaterial}
        castShadow
        receiveShadow
      />
      <ArcadeColumns height={arcadeTop} />
      <mesh
        name="PodiumEave"
        geometry={band}
        material={model ? solidMaterial : eaveMaterial}
        position={[0, PODIUM_HEIGHT_M - 1, 0]}
        castShadow
        receiveShadow
      />
      <mesh name="CourtyardWall" geometry={basin} material={[courtWallMaterial, glassMaterial]} receiveShadow />
      <FinRow
        points={arc}
        spacing={PODIUM_ARC_FIN_SPACING_M}
        y={arcadeTop + upperHeight / 2}
        height={upperHeight * 0.92}
        depth={PODIUM_ARC_FIN_DEPTH_M}
        thickness={PODIUM_ARC_FIN_THICKNESS_M}
        box
        outwardFrom={focus}
        material={podiumArcFinMaterial}
      />
    </group>
  )
}
