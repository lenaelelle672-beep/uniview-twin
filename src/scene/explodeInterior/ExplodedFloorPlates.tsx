import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { listFloorSpecs } from '../../data/floors'
import { EAST_ROOF_SLAB_M, TOWER_ROOF_M } from '../../data/levels'
import { extrudeUp } from '../extrude'
import { explodeOffset, readExplodeMotion } from '../explode'
import { EAST_ROOF_M, PODIUM_HEIGHT_M, podiumFocus, podiumFrontArc, podiumOutline } from '../massing'
import { createRingBand } from '../shell/facade'
import { eastBlockOutline, insetRing, TOWER_OUTLINE_OVERVIEW } from '../shell/rings'
import { useTwinStore } from '../../store/store'

// 炸开后的取景和雾跟内胆在同一个分包里，DemandLoop 一次 import 两样都拿到。
export { ExplodedFocus } from './ExplodedFocus'

const EMPTY_RAYCAST = () => {}
const ABOVE_GROUND_SPECS = listFloorSpecs().filter((spec) => spec.level >= 1)
const EAST_EXPLODE_LEVELS = 5
const EAST_EXPLODE_GAP_M = 6.2
const PODIUM_EXPLODE_LEVELS = 2
const PODIUM_EXPLODE_GAP_M = 5.4
/** 悬停/点选楼层时内胆抽屉向西南视角方向滑出的最大位移（米）。 */
export const DRAWER_PULL_X_M = -1.95
export const DRAWER_PULL_Z_M = 4.25

/** 全部工位岛锚点（均严格落在塔楼西翼、东翼与南翼轮廓内部，避开西南 x∈[-21.68,-15.68] 深竖缝）。 */
export const EXPLODE_ISLAND_ANCHORS: ReadonlyArray<{ x: number; z: number; w: number; d: number }> = [
  // 西翼开放工位区（x < -22.5）
  { x: -26.4, z: 3.2, w: 3.6, d: 1.45 },
  { x: -26.4, z: 7.4, w: 3.6, d: 1.45 },
  { x: -26.4, z: 11.6, w: 3.6, d: 1.45 },
  // 南翼沿幕墙开放工位带（x > -14.2，z ∈ [11.2, 15.0]）
  { x: -9.8, z: 13.0, w: 4.4, d: 1.45 },
  { x: -3.2, z: 13.0, w: 4.4, d: 1.45 },
  { x: 4.2, z: 13.4, w: 4.4, d: 1.45 },
  { x: 11.6, z: 14.2, w: 4.4, d: 1.45 },
  { x: 19.0, z: 15.2, w: 4.2, d: 1.45 },
  // 东翼研发工位区（x ∈ [11.5, 25.5]）
  { x: 16.2, z: -9.6, w: 4.6, d: 1.45 },
  { x: 23.0, z: -9.6, w: 4.4, d: 1.45 },
  { x: 16.2, z: -4.8, w: 4.6, d: 1.45 },
  { x: 23.0, z: -4.8, w: 4.4, d: 1.45 },
  { x: 16.2, z: 1.8, w: 4.6, d: 1.45 },
  { x: 23.2, z: 1.8, w: 4.4, d: 1.45 },
  { x: 16.2, z: 7.2, w: 4.6, d: 1.45 },
  { x: 23.2, z: 7.2, w: 4.4, d: 1.45 },
  // 北侧工位带（核心筒北向走廊外侧）
  { x: -9.5, z: -11.2, w: 4.4, d: 1.4 },
  { x: -2.2, z: -11.2, w: 4.4, d: 1.4 },
  { x: 5.2, z: -11.2, w: 4.4, d: 1.4 },
]

const GUIDE_CORNERS: ReadonlyArray<[number, number]> = [
  [-30.14, -14.89],
  [29.04, -14.89],
  [28.22, 22.63],
  [-31.30, 17.10],
]

const EAST_GUIDE_CORNERS: ReadonlyArray<[number, number]> = [
  [52.0, 10.2],
  [99.2, 10.2],
  [99.2, 111.2],
  [42.0, 111.2],
]

function paintGeometry(geometry: BufferGeometry, hex: string): BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry
  if (nonIndexed !== geometry) geometry.dispose()
  if (nonIndexed.getAttribute('uv')) nonIndexed.deleteAttribute('uv')
  const pos = nonIndexed.getAttribute('position')
  const color = new Color(hex)
  const array = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i += 1) {
    color.toArray(array, i * 3)
  }
  nonIndexed.setAttribute('color', new Float32BufferAttribute(array, 3))
  return nonIndexed
}

function paintedBox(w: number, h: number, d: number, x: number, y: number, z: number, hex: string): BufferGeometry {
  const box = new BoxGeometry(w, h, d)
  box.translate(x, y, z)
  return paintGeometry(box, hex)
}

/** 构建单层合并微缩内胆（实心楼板 + 混凝土核心筒 + 电梯厅 + 玻璃会议区 + 双排工位岛总成）。 */
export function buildExplodedFloorPlateGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []

  // 1. 贴合塔楼真实双翼轮廓（含西南 6m 深竖缝凹槽）的水平楼板顶盖
  const deck = extrudeUp(TOWER_OUTLINE_OVERVIEW, 0.18, [], 'top')
  deck.translate(0, 0.06, 0)
  parts.push(paintGeometry(deck, '#dcd8cf'))

  // 2. 中央钢筋混凝土核心筒（x ∈ [-11.8, 7.2], z ∈ [-6.8, 2.2]，完全避开 x ≤ -15.68 竖缝）
  parts.push(paintedBox(19.0, 2.35, 0.24, -2.3, 1.42, -6.68, '#eaedf1'))
  parts.push(paintedBox(19.0, 2.35, 0.24, -2.3, 1.42, 2.08, '#eaedf1'))
  parts.push(paintedBox(0.24, 2.35, 8.8, -11.68, 1.42, -2.3, '#eaedf1'))
  parts.push(paintedBox(0.24, 2.35, 8.8, 7.08, 1.42, -2.3, '#eaedf1'))
  parts.push(paintedBox(18.6, 0.06, 8.5, -2.3, 0.26, -2.3, '#cfd6de'))
  // 电梯厅门套深灰分格
  for (let i = 0; i < 4; i += 1) {
    parts.push(paintedBox(1.35, 1.95, 0.14, -7.8 + i * 3.6, 1.22, 2.18, '#394350'))
  }

  // 3. 南向协作会议室体块与长会议桌
  for (const mx of [-8.2, -1.2, 5.8]) {
    parts.push(paintedBox(5.2, 2.1, 3.6, mx, 1.29, 6.4, '#b8d0e0'))
    parts.push(paintedBox(3.1, 0.12, 1.2, mx, 0.78, 6.4, '#bfa17a'))
  }

  // 4. 开放办公区双排工位岛（木纹桌面 + 中央屏风 + 两侧座椅 + 显示器暗框）
  for (const island of EXPLODE_ISLAND_ANCHORS) {
    // 桌面
    parts.push(paintedBox(island.w, 0.08, island.d, island.x, 0.76, island.z, '#c5a77e'))
    // 桌腿底架
    parts.push(paintedBox(island.w - 0.25, 0.52, island.d - 0.35, island.x, 0.48, island.z, '#4d5868'))
    // 中央磨砂屏风隔板
    parts.push(paintedBox(island.w - 0.08, 0.26, 0.06, island.x, 0.93, island.z, '#8e9ba8'))
    // 背靠背双排座椅块与窄边屏幕
    const cols = Math.max(2, Math.round(island.w / 1.45))
    const stepX = island.w / cols
    for (let c = 0; c < cols; c += 1) {
      const cx = island.x - island.w / 2 + stepX * (c + 0.5)
      parts.push(paintedBox(0.52, 0.24, 0.06, cx, 1.02, island.z - 0.16, '#2e3744'))
      parts.push(paintedBox(0.52, 0.24, 0.06, cx, 1.02, island.z + 0.16, '#2e3744'))
      parts.push(paintedBox(0.46, 0.48, 0.42, cx, 0.58, island.z - 0.95, '#384859'))
      parts.push(paintedBox(0.46, 0.48, 0.42, cx, 0.58, island.z + 0.95, '#384859'))
    }
  }

  const merged = mergeGeometries(parts, false)
  parts.forEach((part) => part.dispose())
  if (!merged) throw new Error('爆炸内胆几何为空')
  merged.computeBoundingSphere()
  return merged
}

/** 构建东楼（研发中心 F4~F8）爆炸抽离内胆（研发大平层楼板 + 实验室核心区 + 研发长桌阵列）。 */
export function buildEastExplodedPlateGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const ring = insetRing(eastBlockOutline(), 0.65)
  const deck = extrudeUp(ring, 0.2, [], 'top')
  deck.translate(0, 0.05, 0)
  parts.push(paintGeometry(deck, '#dbd7ce'))

  // 东楼南北双核心筒与研发实验室体块
  parts.push(paintedBox(12.5, 2.2, 14.0, 76.5, 1.35, 34.0, '#eaedf1'))
  parts.push(paintedBox(12.5, 2.2, 14.0, 76.5, 1.35, 78.0, '#eaedf1'))
  parts.push(paintedBox(9.6, 1.95, 10.5, 62.5, 1.22, 56.0, '#b5cde0'))

  // 东侧沿窗与西弧侧研发工位岛阵列
  for (const z of [20, 28, 46, 54, 64, 72, 90, 98, 104]) {
    parts.push(paintedBox(6.8, 0.08, 1.55, 91.2, 0.76, z, '#c4a67d'))
    parts.push(paintedBox(6.6, 0.24, 0.06, 91.2, 0.92, z, '#8d9aa7'))
    parts.push(paintedBox(6.2, 0.46, 0.44, 91.2, 0.56, z - 1.0, '#384859'))
    parts.push(paintedBox(6.2, 0.46, 0.44, 91.2, 0.56, z + 1.0, '#384859'))
    if (z >= 46 && z <= 98) {
      parts.push(paintedBox(6.2, 0.08, 1.55, 61.5, 0.76, z, '#c4a67d'))
      parts.push(paintedBox(6.0, 0.24, 0.06, 61.5, 0.92, z, '#8d9aa7'))
    }
  }

  const merged = mergeGeometries(parts, false)
  parts.forEach((part) => part.dispose())
  if (!merged) throw new Error('东楼爆炸内胆几何为空')
  merged.computeBoundingSphere()
  return merged
}

/** 构建弧形裙房（F1~F2 展厅与协作连廊）爆炸抽离内胆，补齐「主塔 + 弧形裙房 + 东侧研发楼」三体量联动爆炸。 */
export function buildPodiumExplodedPlateGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const deck = extrudeUp(podiumOutline(), 0.18, [], 'top')
  deck.translate(0, 0.05, 0)
  parts.push(paintGeometry(deck, '#dedad1'))

  // 沿弧廊内侧布置展厅沙盘台、弧形洽谈岛与连接桥办公组团
  const arc = podiumFrontArc()
  const focus = podiumFocus()
  for (let i = 2; i < arc.length - 2; i += 3) {
    const [ax, az] = arc[i]!
    const vx = ax - focus[0]
    const vz = az - focus[1]
    const len = Math.hypot(vx, vz) || 1
    // 从外弧玻璃向室内内退 5.2m，严格落在裙房轮廓内
    const ix = ax - (vx / len) * 5.2
    const iz = az - (vz / len) * 5.2
    const yaw = Math.atan2(vx, vz)
    const table = new BoxGeometry(3.4, 0.12, 1.35)
    table.rotateY(yaw)
    table.translate(ix, 0.78, iz)
    parts.push(paintGeometry(table, '#c5a77e'))

    const plinth = new BoxGeometry(2.8, 0.52, 0.95)
    plinth.rotateY(yaw)
    plinth.translate(ix, 0.46, iz)
    parts.push(paintGeometry(plinth, '#4d596a'))
  }

  const merged = mergeGeometries(parts, false)
  parts.forEach((part) => part.dispose())
  if (!merged) throw new Error('裙房爆炸内胆几何为空')
  merged.computeBoundingSphere()
  return merged
}

export interface AlarmSpot {
  floorIndex: number
  x: number
  z: number
}

/** 按各层真实告警数在工位岛上生成对应的红色告警状态点（每层最多 6 处代表簇）。 */
export function buildExplodeAlarmSpots(floors: ReadonlyArray<{ id: string; alarmCount: number }>): AlarmSpot[] {
  const byId = new Map(floors.map((floor) => [floor.id, floor.alarmCount]))
  const spots: AlarmSpot[] = []
  ABOVE_GROUND_SPECS.forEach((spec, idx) => {
    const alarms = byId.get(spec.id) ?? 0
    if (alarms <= 0) return
    const count = Math.min(6, Math.max(1, Math.round(alarms / 6)))
    for (let s = 0; s < count; s += 1) {
      const anchor = EXPLODE_ISLAND_ANCHORS[(idx * 5 + s * 3) % EXPLODE_ISLAND_ANCHORS.length]!
      const side = s % 2 === 0 ? -0.18 : 0.18
      spots.push({
        floorIndex: idx + 1,
        x: anchor.x + ((s % 3) - 1) * 1.1,
        z: anchor.z + side,
      })
    }
  })
  return spots
}

export function ExplodedFloorPlates() {
  const invalidate = useThree((state) => state.invalidate)
  const presentation = useTwinStore((state) => state.presentation)
  const night = useTwinStore((state) => state.dayNight === 'night')
  const floors = useTwinStore((state) => state.floors)
  const plateGeometry = useMemo(() => buildExplodedFloorPlateGeometry(), [])
  const eastPlateGeometry = useMemo(() => buildEastExplodedPlateGeometry(), [])
  const podiumPlateGeometry = useMemo(() => buildPodiumExplodedPlateGeometry(), [])
  const rimGeometry = useMemo(() => createRingBand(TOWER_OUTLINE_OVERVIEW, 0.26, 0.46, 0.52, 0.14), [])
  const spotGeometry = useMemo(() => new BoxGeometry(0.62, 0.32, 0.12), [])
  const plateMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        name: '爆炸楼层内胆',
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    [],
  )
  const modelMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        name: '爆炸楼层白模内胆',
        color: '#eceef0',
        roughness: 0.72,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    [],
  )
  const spotMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        name: '爆炸告警工位点',
        color: '#ff5a4d',
        toneMapped: false,
      }),
    [],
  )
  const rimMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        name: '爆炸激活楼层金框',
        color: '#ffb84d',
        toneMapped: false,
      }),
    [],
  )
  const railGeometry = useMemo(() => {
    const geom = new BufferGeometry()
    const total = GUIDE_CORNERS.length + EAST_GUIDE_CORNERS.length
    const positions = new Float32Array(total * 2 * 3)
    GUIDE_CORNERS.forEach(([x, z], i) => {
      positions[i * 6] = x
      positions[i * 6 + 1] = 0
      positions[i * 6 + 2] = z
      positions[i * 6 + 3] = x
      positions[i * 6 + 4] = TOWER_ROOF_M
      positions[i * 6 + 5] = z
    })
    const base = GUIDE_CORNERS.length * 6
    EAST_GUIDE_CORNERS.forEach(([x, z], i) => {
      positions[base + i * 6] = x
      positions[base + i * 6 + 1] = EAST_ROOF_SLAB_M
      positions[base + i * 6 + 2] = z
      positions[base + i * 6 + 3] = x
      positions[base + i * 6 + 4] = EAST_ROOF_M
      positions[base + i * 6 + 5] = z
    })
    geom.setAttribute('position', new Float32BufferAttribute(positions, 3))
    return geom
  }, [])
  const railMaterial = useMemo(
    () =>
      new LineBasicMaterial({
        color: '#6e94ba',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    [],
  )

  const alarmSpots = useMemo(() => buildExplodeAlarmSpots(floors), [floors])
  const platesRef = useRef<InstancedMesh>(null)
  const eastPlatesRef = useRef<InstancedMesh>(null)
  const podiumPlatesRef = useRef<InstancedMesh>(null)
  const spotsRef = useRef<InstancedMesh>(null)
  const railsRef = useRef<LineSegments>(null)
  const rimRef = useRef<Mesh>(null)
  const dummy = useMemo(() => new Object3D(), [])
  const drawerSlides = useMemo(() => new Float32Array(ABOVE_GROUND_SPECS.length), [])
  const drawerWake = useRef(0)
  const lastProgress = useRef(Number.NaN)
  const lastActiveFloor = useRef<string | null>(null)

  const askDrawerFrame = () => {
    if (drawerWake.current) return
    drawerWake.current = window.requestAnimationFrame(() => {
      drawerWake.current = 0
      invalidate()
    })
  }

  useEffect(() => {
    return () => {
      if (drawerWake.current) window.cancelAnimationFrame(drawerWake.current)
      plateGeometry.dispose()
      eastPlateGeometry.dispose()
      podiumPlateGeometry.dispose()
      rimGeometry.dispose()
      spotGeometry.dispose()
      plateMaterial.dispose()
      modelMaterial.dispose()
      spotMaterial.dispose()
      rimMaterial.dispose()
      railGeometry.dispose()
      railMaterial.dispose()
    }
  }, [eastPlateGeometry, modelMaterial, plateGeometry, plateMaterial, podiumPlateGeometry, railGeometry, railMaterial, rimGeometry, rimMaterial, spotGeometry, spotMaterial])

  useLayoutEffect(() => {
    plateMaterial.emissive.set(night ? '#1c2a3e' : '#000000')
    plateMaterial.emissiveIntensity = night ? 0.35 : 0
    plateMaterial.needsUpdate = true
    lastProgress.current = Number.NaN
    invalidate()
  }, [invalidate, night, plateMaterial, presentation, alarmSpots])

  useFrame((_, delta) => {
    const { view, exploded, hoveredFloor, selectedFloor } = useTwinStore.getState()
    const motion = window.__twinExplode?.progress ?? readExplodeMotion().progress
    const progress = view === 'building' ? motion : 0
    const visible = view === 'building' && (exploded || progress > 1e-3)
    const activeFloor = hoveredFloor ?? selectedFloor
    // ABOVE_GROUND_SPECS 从 F1 起排，位置加 1 就是 explodeOffset 用的楼层序号（B1 = 0）。
    const at = visible && activeFloor ? ABOVE_GROUND_SPECS.findIndex((spec) => spec.id === activeFloor) : -1
    const activeIdx = at < 0 ? -1 : at + 1

    const plates = platesRef.current
    const eastPlates = eastPlatesRef.current
    const podiumPlates = podiumPlatesRef.current
    const spots = spotsRef.current
    const rails = railsRef.current
    const rim = rimRef.current
    if (plates) plates.visible = visible
    if (eastPlates) eastPlates.visible = visible && progress > 0.04
    if (podiumPlates) podiumPlates.visible = visible && progress > 0.04
    if (spots) spots.visible = visible && presentation !== 'model' && alarmSpots.length > 0
    if (rails) rails.visible = visible && progress > 0.02

    if (!visible) {
      if (rim) rim.visible = false
      drawerSlides.fill(0)
      lastProgress.current = 0
      lastActiveFloor.current = null
      return
    }

    // 悬停/选中楼层的抽屉式阻尼滑出（0 → 1），停稳后不再请求续帧
    const stepRate = Math.min(1, Math.max(0.08, delta * 14))
    let drawerMoving = false
    for (let i = 0; i < ABOVE_GROUND_SPECS.length; i += 1) {
      const target = activeIdx === i + 1 && progress > 0.25 ? 1 : 0
      const cur = drawerSlides[i] ?? 0
      const diff = target - cur
      if (Math.abs(diff) > 0.002) {
        drawerSlides[i] = cur + diff * stepRate
        drawerMoving = true
      } else if (cur !== target) {
        drawerSlides[i] = target
        drawerMoving = true
      }
    }
    if (drawerMoving) askDrawerFrame()

    if (rim) {
      if (activeIdx >= 1) {
        const spec = ABOVE_GROUND_SPECS[activeIdx - 1]
        const slide = drawerSlides[activeIdx - 1] ?? 0
        if (spec) {
          rim.visible = true
          rim.position.set(
            DRAWER_PULL_X_M * slide,
            spec.elevation + explodeOffset(activeIdx, progress),
            DRAWER_PULL_Z_M * slide,
          )
        } else {
          rim.visible = false
        }
      } else {
        rim.visible = false
      }
    }

    if (!drawerMoving && Math.abs(progress - lastProgress.current) < 1e-4 && activeFloor === lastActiveFloor.current) {
      return
    }
    lastProgress.current = progress
    lastActiveFloor.current = activeFloor

    if (plates) {
      ABOVE_GROUND_SPECS.forEach((spec, idx) => {
        const slide = drawerSlides[idx] ?? 0
        const y = spec.elevation + explodeOffset(idx + 1, progress)
        dummy.position.set(DRAWER_PULL_X_M * slide, y, DRAWER_PULL_Z_M * slide)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        plates.setMatrixAt(idx, dummy.matrix)
      })
      plates.count = ABOVE_GROUND_SPECS.length
      plates.instanceMatrix.needsUpdate = true
      plates.computeBoundingSphere()
    }

    if (eastPlates) {
      for (let i = 0; i < EAST_EXPLODE_LEVELS; i += 1) {
        const y = EAST_ROOF_M + (i + 1) * EAST_EXPLODE_GAP_M * progress
        dummy.position.set(0, y, 0)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        eastPlates.setMatrixAt(i, dummy.matrix)
      }
      eastPlates.count = EAST_EXPLODE_LEVELS
      eastPlates.instanceMatrix.needsUpdate = true
      eastPlates.computeBoundingSphere()
    }

    if (podiumPlates) {
      for (let i = 0; i < PODIUM_EXPLODE_LEVELS; i += 1) {
        const y = PODIUM_HEIGHT_M + 0.6 + (i + 1) * PODIUM_EXPLODE_GAP_M * progress
        dummy.position.set(0, y, 0)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        podiumPlates.setMatrixAt(i, dummy.matrix)
      }
      podiumPlates.count = PODIUM_EXPLODE_LEVELS
      podiumPlates.instanceMatrix.needsUpdate = true
      podiumPlates.computeBoundingSphere()
    }

    if (spots && alarmSpots.length > 0) {
      alarmSpots.forEach((spot, idx) => {
        const spec = ABOVE_GROUND_SPECS[spot.floorIndex - 1]
        if (!spec) return
        const slide = drawerSlides[spot.floorIndex - 1] ?? 0
        const y = spec.elevation + explodeOffset(spot.floorIndex, progress) + 1.08
        dummy.position.set(spot.x + DRAWER_PULL_X_M * slide, y, spot.z + DRAWER_PULL_Z_M * slide)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        spots.setMatrixAt(idx, dummy.matrix)
      })
      spots.count = alarmSpots.length
      spots.instanceMatrix.needsUpdate = true
      spots.computeBoundingSphere()
    }

    if (rails) {
      const pos = railGeometry.getAttribute('position')
      const topY = TOWER_ROOF_M + explodeOffset(ABOVE_GROUND_SPECS.length, progress)
      for (let i = 0; i < GUIDE_CORNERS.length; i += 1) {
        pos.setY(i * 2 + 1, topY)
      }
      const eastTopY = EAST_ROOF_M + EAST_EXPLODE_LEVELS * EAST_EXPLODE_GAP_M * progress
      const baseIdx = GUIDE_CORNERS.length * 2
      for (let i = 0; i < EAST_GUIDE_CORNERS.length; i += 1) {
        pos.setY(baseIdx + i * 2 + 1, eastTopY)
      }
      pos.needsUpdate = true
      railMaterial.opacity = Math.min(0.45, progress * 0.45)
    }
  })

  return (
    <group name="ExplodedBuildingInterior">
      <instancedMesh
        ref={platesRef}
        name="ExplodeTowerPlates"
        args={[plateGeometry, presentation === 'model' ? modelMaterial : plateMaterial, ABOVE_GROUND_SPECS.length]}
        visible={false}
        frustumCulled={false}
        receiveShadow
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <instancedMesh
        ref={eastPlatesRef}
        name="ExplodeEastPlates"
        args={[eastPlateGeometry, presentation === 'model' ? modelMaterial : plateMaterial, EAST_EXPLODE_LEVELS]}
        visible={false}
        frustumCulled={false}
        receiveShadow
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <instancedMesh
        ref={podiumPlatesRef}
        name="ExplodePodiumPlates"
        args={[podiumPlateGeometry, presentation === 'model' ? modelMaterial : plateMaterial, PODIUM_EXPLODE_LEVELS]}
        visible={false}
        frustumCulled={false}
        receiveShadow
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <instancedMesh
        ref={spotsRef}
        name="ExplodeAlarmSpots"
        args={[spotGeometry, spotMaterial, Math.max(1, alarmSpots.length)]}
        visible={false}
        frustumCulled={false}
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <mesh
        ref={rimRef}
        name="ExplodeActiveRim"
        geometry={rimGeometry}
        material={rimMaterial}
        visible={false}
        frustumCulled={false}
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <lineSegments
        ref={railsRef}
        name="ExplodeGuideRails"
        geometry={railGeometry}
        material={railMaterial}
        visible={false}
        frustumCulled={false}
        onUpdate={(line) => {
          line.raycast = EMPTY_RAYCAST
        }}
      />
    </group>
  )
}

export default ExplodedFloorPlates
