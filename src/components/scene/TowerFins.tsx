import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Object3D, type InstancedMesh, type Material } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { finsAlong, type FinPoint } from '../../scene/massing'
import { listFloorSpecs } from '../../data/floors'
import { readExplodeMotion } from '../../scene/explode'
import { eaveMaterial, finMaterial, jointMaterial } from '../../scene/materials'
import { TOWER_OUTLINE_OVERVIEW } from '../../scene/shell/rings'
import { isFloorCurtainOpen, isFloorShellHidden } from '../../scene/stage/cut'
import { useTwinStore } from '../../store/store'
import {
  splitTowerFinLoops,
  TOWER_WEST_FIN_DEPTH_M,
  TOWER_WEST_FIN_SPACING_M,
  TOWER_WEST_FIN_THICKNESS_M,
} from '../../scene/towerWestFins'

/**
 * T135：塔楼 FinRow 间距（米）。
 * 对照 exterior/04：下层塔楼水平层带中位 41 px，按 F04–F07 层高 4.2 m → 0.1024 m/px；
 * 正面规则竖肋间距 14–15 px（中位 14.5）→ 约 1.49 m。
 * user-real-2 大面中段层带约 17–18 px、竖肋约 6 px → 约 1.43 m。
 * 须严于裙房原 2.2 m 与原幕墙格线 1.55 m，取 1.4 m（亦与 4.2 m 层高整除）。
 */
export const TOWER_FIN_SPACING_M = 1.4
export { TOWER_WEST_FIN_SPACING_M }

/** 闭合的总览轮廓，供 finsAlong 绕塔一圈。 */
export function towerFinLoop(): Array<[number, number]> {
  return [...TOWER_OUTLINE_OVERVIEW, TOWER_OUTLINE_OVERVIEW[0]]
}

/** 塔楼轮廓形心，给 FinRow 判断外侧法线。 */
export function towerFocus(): [number, number] {
  const ring = TOWER_OUTLINE_OVERVIEW
  const n = ring.length
  return [
    ring.reduce((sum, [x]) => sum + x, 0) / n,
    ring.reduce((sum, [, z]) => sum + z, 0) / n,
  ]
}

const TOWER_FIN_POINTS = towerFinLoop()
const TOWER_FIN_FOCUS = towerFocus()
const TOWER_FIN_SPLIT = splitTowerFinLoops(TOWER_FIN_POINTS)

// The two exposed end walls are separated by a recessed glass slot.
const outline = TOWER_OUTLINE_OVERVIEW
const westEnds = [
  { start: outline[0], end: outline.at(-1)!, bays: 8 },
  { start: outline.at(-5)!, end: outline.at(-4)!, bays: 10 },
]

function onWestSideWall(fin: FinPoint) {
  return !westEnds.some(({ start, end }) =>
    Math.abs(fin.x - (start[0] - TOWER_WEST_FIN_DEPTH_M * 0.45)) < 0.001 &&
    fin.z >= Math.min(start[1], end[1]) && fin.z <= Math.max(start[1], end[1]))
}

// Normalized to one storey so the shared frames follow each floor through cutaway and explode.
function makeWestFrames(lower: boolean, transom: boolean) {
  const sections: BoxGeometry[] = []
  for (const { start: [x, z0], end: [, z1], bays } of westEnds) {
    const span = z1 - z0
    const divisions = lower ? bays / 2 : bays
    for (let i = 0; i <= divisions; i++) {
      const jamb = i === 0 || i === divisions
      sections.push(new BoxGeometry(jamb ? 1.06 : 0.55, 1, jamb ? 0.72 : 0.26)
        .translate(jamb ? x : x - 0.27, 0, z0 + span * i / divisions))
    }
    if (transom) {
      sections.push(new BoxGeometry(0.22, 0.065, Math.abs(span))
        .translate(x - 0.48, -0.5 + 0.065 / 2, (z0 + z1) / 2))
    }
  }
  const geometry = mergeGeometries(sections)
  sections.forEach(section => section.dispose())
  if (!geometry) throw new Error('塔楼西立面边框为空')
  return geometry
}

const lowerFrames = makeWestFrames(true, false)
const upperFrames = makeWestFrames(false, false)
const transomFrames = makeWestFrames(false, true)

const REST_FIN_DEPTH_M = 0.34
const REST_FIN_THICKNESS_M = 0.1

const finBoxes = new Map<string, BoxGeometry>()

/** 单位高度的肋。每个实例按自己那层的净高缩放，逐层挂和整塔合批共用同一份几何。 */
function finBox(thickness: number, depth: number): BoxGeometry {
  const key = `${thickness}:${depth}`
  let box = finBoxes.get(key)
  if (!box) {
    // X 是沿墙的肋宽，Z 是法向伸出。实例的 rotY 把 +Z 转到外法向。
    box = new BoxGeometry(thickness, 1, depth)
    finBoxes.set(key, box)
  }
  return box
}

interface FinLevel {
  elevation: number
  height: number
}

/**
 * 塔楼铝翅合批：同一翼的几段折线进一个 InstancedMesh，传多层时整塔一次绘制。
 * 写在这个晚挂模块里。裙房和东楼仍用 Fins.tsx 的 FinRow，那份在首屏包里，不为塔楼加参数。
 */
function TowerFinBatch({
  loops,
  levels,
  spacing,
  depth,
  thickness,
  material,
  include,
  castShadow = true,
}: {
  loops: Array<Array<[number, number]>>
  levels: readonly FinLevel[]
  spacing: number
  depth: number
  thickness: number
  material: Material
  include?: (fin: FinPoint) => boolean
  castShadow?: boolean
}) {
  const fins = useMemo(() => {
    const row = loops.flatMap((points) => finsAlong(points, spacing, TOWER_FIN_FOCUS, depth * 0.45))
    return include ? row.filter(include) : row
  }, [depth, include, loops, spacing])
  const ref = useRef<InstancedMesh>(null)
  const count = fins.length * levels.length

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const dummy = new Object3D()
    let cursor = 0
    for (const level of levels) {
      dummy.scale.set(1, Math.max(0.1, level.height - 0.04), 1)
      for (const fin of fins) {
        dummy.position.set(fin.x, level.elevation + level.height / 2, fin.z)
        dummy.rotation.set(0, fin.rotY, 0)
        dummy.updateMatrix()
        mesh.setMatrixAt(cursor, dummy.matrix)
        cursor += 1
      }
    }
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [count, fins, levels])

  if (count === 0) return null
  return (
    <instancedMesh
      ref={ref}
      args={[finBox(thickness, depth), material, count]}
      castShadow={castShadow}
      receiveShadow
      frustumCulled={false}
      // 几何和材质都是共用的，卸载这一批时不能跟着释放。
      dispose={null}
    />
  )
}

function TowerFinRows({ levels }: { levels: readonly FinLevel[] }) {
  return (
    <>
      <TowerFinBatch
        loops={TOWER_FIN_SPLIT.west}
        levels={levels}
        spacing={TOWER_WEST_FIN_SPACING_M}
        depth={TOWER_WEST_FIN_DEPTH_M}
        thickness={TOWER_WEST_FIN_THICKNESS_M}
        material={finMaterial}
        include={onWestSideWall}
      />
      {/* 南翼细肋只有 0.1 m 宽，投影在总览里看不出来，不进阴影通道。 */}
      <TowerFinBatch
        loops={TOWER_FIN_SPLIT.rest}
        levels={levels}
        spacing={TOWER_FIN_SPACING_M}
        depth={REST_FIN_DEPTH_M}
        thickness={REST_FIN_THICKNESS_M}
        material={jointMaterial}
        castShadow={false}
      />
    </>
  )
}

function FloorFinRow({
  id,
  elevation,
  height,
  level,
}: {
  id: string
  elevation: number
  level: number
  height: number
}) {
  const hidden = useTwinStore((state) => isFloorShellHidden(state.view, state.selectedFloor, elevation))
  const opened = useTwinStore((state) => isFloorCurtainOpen(state.view, state.selectedFloor, id))
  const levels = useMemo(() => [{ elevation, height }], [elevation, height])
  if (hidden || opened) return null
  return (
    <group name={`FloorFins-${id}`}>
      <mesh
        name={`TowerWestFrames-${id}`}
        geometry={level < 4 ? lowerFrames : level % 2 === 0 ? transomFrames : upperFrames}
        material={eaveMaterial}
        position={[0, elevation + height / 2, 0]}
        scale={[1, height - 0.025, 1]}
        dispose={null}
      />
      <TowerFinRows levels={levels} />
    </group>
  )
}

/**
 * 爆炸、进层时每层一组，跟着各自的楼层走。
 * 总览收拢且静止时整塔合成 3 次绘制：西端边框 1 次，两翼铝翅各 1 次。
 */
export function TowerFins() {
  const floors = useMemo(() => listFloorSpecs().filter((floor) => floor.level >= 1), [])
  const storeSplit = useTwinStore(
    (state) => state.view !== 'building' || state.exploded || (state.explodeProgress ?? 0) > 0,
  )
  const [motionActive, setMotionActive] = useState(false)

  useEffect(() => {
    if (storeSplit) setMotionActive(true)
  }, [storeSplit])

  useFrame(() => {
    const motion = readExplodeMotion()
    const moving = motion.animating || motion.progress > 1e-4 || (window.__twinExplode?.progress ?? 0) > 1e-4
    const next = storeSplit || moving
    if (next !== motionActive) setMotionActive(next)
  })

  const perFloor = storeSplit || motionActive
  const mergedWestFrames = useMemo(() => {
    const parts = floors.map((floor) => {
      const base = floor.level < 4 ? lowerFrames : floor.level % 2 === 0 ? transomFrames : upperFrames
      const clone = base.clone()
      clone.scale(1, floor.height - 0.025, 1)
      clone.translate(0, floor.elevation + floor.height / 2, 0)
      return clone
    })
    const merged = mergeGeometries(parts)
    parts.forEach((part) => part.dispose())
    return merged
  }, [floors])

  if (!perFloor && mergedWestFrames) {
    return (
      <group name="TowerFins">
        <mesh name="TowerWestFramesMerged" geometry={mergedWestFrames} material={eaveMaterial} dispose={null} />
        <TowerFinRows levels={floors} />
      </group>
    )
  }

  return (
    <group name="TowerFins">
      {floors.map((floor) => (
        <FloorFinRow key={floor.id} id={floor.id} level={floor.level} elevation={floor.elevation} height={floor.height} />
      ))}
    </group>
  )
}

export default TowerFins
