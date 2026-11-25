import { useMemo } from 'react'
import { BoxGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { FinPoint } from '../../scene/massing'
import { listFloorSpecs } from '../../data/floors'
import { eaveMaterial, finMaterial, jointMaterial } from '../../scene/materials'
import { TOWER_OUTLINE_OVERVIEW } from '../../scene/shell/rings'
import { isFloorCurtainOpen, isFloorShellHidden } from '../../scene/stage/cut'
import { useTwinStore } from '../../store/store'
import { FinRow } from './Fins'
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
      {TOWER_FIN_SPLIT.west.map((points, index) => (
        <FinRow
          key={`west-${index}`}
          points={points}
          spacing={TOWER_WEST_FIN_SPACING_M}
          y={elevation + height / 2}
          height={height - 0.04}
          depth={TOWER_WEST_FIN_DEPTH_M}
          thickness={TOWER_WEST_FIN_THICKNESS_M}
          box
          material={finMaterial}
          include={onWestSideWall}
          outwardFrom={TOWER_FIN_FOCUS}
        />
      ))}
      {TOWER_FIN_SPLIT.rest.map((points, index) => (
        <FinRow
          key={`rest-${index}`}
          points={points}
          spacing={TOWER_FIN_SPACING_M}
          box
          depth={0.34}
          thickness={0.10}
          y={elevation + height / 2}
          height={height - 0.04}
          material={jointMaterial}
          outwardFrom={TOWER_FIN_FOCUS}
        />
      ))}
    </group>
  )
}

/** 两翼分层实例随各自的楼层展开。 */
export function TowerFins() {
  const floors = useMemo(() => listFloorSpecs().filter((floor) => floor.level >= 1), [])
  return (
    <group name="TowerFins">
      {floors.map((floor) => (
        <FloorFinRow key={floor.id} id={floor.id} level={floor.level} elevation={floor.elevation} height={floor.height} />
      ))}
    </group>
  )
}

export default TowerFins
