import { getFloorPlan } from '../floors/cache'
import type { FloorColumn, FloorPlan } from '../floors/types'
import type { Desk, Device, DeviceStatus } from '../types'
import {
  B1_ATRIUM,
  B1_CORE,
  B1_ROOMS,
  CORE,
  KITCHEN,
  MEETINGS,
  PANTRY,
  RECEPTION,
  b1Columns,
  b1CoreOffset,
  fanOutline,
  towerColumns,
  type Aabb,
} from '../scene/stage/layout'
import { b1SlabBounds, b1SlabOutline } from '../scene/stage/b1Plan'
import {
  COLUMN_SIZE_M,
  kitchenBoxes,
  meetingGlassBoxes,
  privateRoomBoxes,
  towerCoreBoxes,
  type BoxSpec,
} from '../scene/stage/geometry'
import { TOWER } from '../scene/siteGeometry'
import { workstationPosition } from '../scene/stage/workstationPosition'
import { statusLabel } from '../alarms/labels'

export interface PlanBounds {
  minX: number
  minZ: number
  width: number
  depth: number
}

export interface PlanRect {
  x: number
  z: number
  w: number
  d: number
}

export interface PlanRoom {
  name: string
  x0: number
  x1: number
  z0: number
  z1: number
}

export interface FloorPlanGeometry {
  floorId: string
  bounds: PlanBounds
  outline: { x0: number; x1: number; z0: number; z1: number }
  /** 楼板折线。B1 与三维 B1Slab 同为 b1SlabOutline()；塔楼为 null，按 outline 画矩形。 */
  slab: Array<[number, number]> | null
  rooms: PlanRoom[]
  /** Modelled walls are boxes. Drawing-derived walls retain their original CAD segment endpoints. */
  walls: PlanRect[]
  wallPath?: string
  /** 柱保留图纸的宽深与圆/方截面；fallback 使用舞台默认柱尺寸。 */
  columns: FloorColumn[]
  /** 所有柱合成的世界坐标 SVG path；视图只需平移到各自的 viewBox。 */
  columnPath: string
  atrium: { cx: number; cz: number; rx: number; rz: number } | null
  fan: Array<[number, number]> | null
}

export interface PlanDesk {
  id: string
  /** 官方工位编码。展示用；点选和定位仍用 id。 */
  code?: string
  x: number
  z: number
  /** 桌上没有电脑设备时为 null（空位）。有设备才分在线/空闲/告警/离线。 */
  status: DeviceStatus | null
}

export const EMPTY_DESK_LABEL = '空位'

/** 蓝图、小地图、图例共用的状态文字；空位单独一类，不混进离线。 */
export function deskStatusLabel(status: DeviceStatus | null): string {
  return status === null ? EMPTY_DESK_LABEL : statusLabel(status)
}

const PAD_M = 2
const drawingGeometry = new WeakMap<FloorPlan, FloorPlanGeometry>()

function room(name: string, box: Aabb): PlanRoom {
  return { name, x0: box.x0, x1: box.x1, z0: box.z0, z1: box.z1 }
}

function isPlanWall(box: BoxSpec): boolean {
  if (box.h < 2) return false
  const thinX = box.w <= 0.4
  const thinZ = box.d <= 0.4
  return thinX !== thinZ
}

function wallRects(boxes: BoxSpec[]): PlanRect[] {
  return boxes.filter(isPlanWall).map((box) => ({ x: box.x, z: box.z, w: box.w, d: box.d }))
}

function fallbackColumns(points: Array<{ x: number; z: number }>): FloorColumn[] {
  return points.map((point, index) => ({
    id: `fallback-column-${index + 1}`,
    x: point.x,
    z: point.z,
    w: COLUMN_SIZE_M,
    d: COLUMN_SIZE_M,
    shape: 'rect',
  }))
}

function columnPath(columns: readonly FloorColumn[]): string {
  return columns
    .map((column) => {
      const left = column.x - column.w / 2
      const top = column.z - column.d / 2
      if (column.shape === 'rect') return `M${left},${top}h${column.w}v${column.d}h${-column.w}Z`
      const rx = column.w / 2
      const ry = column.d / 2
      return `M${left},${column.z}a${rx},${ry} 0 1,1 ${column.w},0a${rx},${ry} 0 1,1 ${-column.w},0Z`
    })
    .join('')
}

function shift(boxes: BoxSpec[], dx: number, dz: number): BoxSpec[] {
  return boxes.map((box) => ({ ...box, x: box.x + dx, z: box.z + dz }))
}

function boundsOf(outline: FloorPlanGeometry['outline']): PlanBounds {
  return {
    minX: outline.x0 - PAD_M,
    minZ: outline.z0 - PAD_M,
    width: outline.x1 - outline.x0 + PAD_M * 2,
    depth: outline.z1 - outline.z0 + PAD_M * 2,
  }
}

/** 当前楼层的墙、房间和柱。坐标来自 T004 的 layout / geometry，不另写一套平面。 */
export function floorPlanGeometry(floorId: string): FloorPlanGeometry {
  if (floorId === 'B1') {
    const outline = b1SlabBounds()
    const core = b1CoreOffset()
    const columns = fallbackColumns(b1Columns())
    const rooms = [
      room('核心筒', B1_CORE),
      room('厨房', KITCHEN),
      ...B1_ROOMS.map((box, index) => room(`包厢 ${index + 1}`, box)),
    ]
    const walls = wallRects([
      ...shift(towerCoreBoxes(), core.x, core.z),
      ...privateRoomBoxes(B1_ROOMS).glass,
      ...kitchenBoxes(),
    ])
    return {
      floorId,
      bounds: boundsOf(outline),
      outline,
      slab: b1SlabOutline(),
      rooms,
      walls,
      columns,
      columnPath: columnPath(columns),
      atrium: { cx: B1_ATRIUM.cx, cz: B1_ATRIUM.cz, rx: B1_ATRIUM.rx, rz: B1_ATRIUM.rz },
      fan: fanOutline(),
    }
  }

  const plan = getFloorPlan(floorId)
  if (plan) {
    let geometry = drawingGeometry.get(plan)
    if (!geometry) {
      geometry = geometryFromJson(plan)
      drawingGeometry.set(plan, geometry)
    }
    return geometry
  }

  const outline = { x0: TOWER.minX, x1: TOWER.maxX, z0: TOWER.minZ, z1: TOWER.maxZ }
  const columns = fallbackColumns(towerColumns())
  const rooms = [
    room('核心筒', CORE),
    ...MEETINGS.map((box, index) => room(`会议室 ${index + 1}`, box)),
    room('前台', RECEPTION),
    room('茶水间', PANTRY),
  ]
  return {
    floorId,
    bounds: boundsOf(outline),
    outline,
    slab: null,
    rooms,
    walls: wallRects([...towerCoreBoxes(), ...meetingGlassBoxes()]),
    columns,
    columnPath: columnPath(columns),
    atrium: null,
    fan: null,
  }
}

function ringAabb(ring: Array<[number, number]>): { x0: number; x1: number; z0: number; z1: number } {
  let x0 = Infinity
  let x1 = -Infinity
  let z0 = Infinity
  let z1 = -Infinity
  for (const [x, z] of ring) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    z0 = Math.min(z0, z)
    z1 = Math.max(z1, z)
  }
  return { x0, x1, z0, z1 }
}

function geometryFromJson(plan: FloorPlan): FloorPlanGeometry {
  const outline = ringAabb(plan.outline)
  const rooms: PlanRoom[] = []
  for (const item of plan.rooms) {
    if (!item.polygon || item.polygon.length < 3) continue
    const box = ringAabb(item.polygon)
    rooms.push({ name: item.name, ...box })
  }
  const segments: string[] = []
  for (const { a, b } of plan.walls) {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) continue
    segments.push(`M${a}L${b}`)
  }
  const columns = plan.columns
  return {
    floorId: plan.floorId,
    bounds: boundsOf(outline),
    outline,
    slab: plan.outline,
    rooms: rooms.slice(0, 80),
    walls: [],
    wallPath: segments.join(''),
    columns,
    columnPath: columnPath(columns),
    atrium: null,
    fan: null,
  }
}

/** 工位落点只走 workstationPosition。状态跟该工位电脑，和三维显示器同一套。 */
export function planDesks(floorId: string, desks: Desk[], devices: Device[]): PlanDesk[] {
  const marks: PlanDesk[] = []
  const pcStatus = new Map<string, DeviceStatus>()
  for (const { type, deskId, status } of devices) {
    if (type === 'pc' && deskId && !pcStatus.has(deskId)) pcStatus.set(deskId, status)
  }
  for (const desk of desks
    .filter((desk) => desk.floorId === floorId)
    .sort((desk, other) => desk.index - other.index)) {
    try {
      const position = workstationPosition(floorId, desk.id)
      const code = desk.code?.trim()
      marks.push({
        id: desk.id,
        ...(code ? { code } : {}),
        x: position.x,
        z: position.z,
        status: pcStatus.get(desk.id) ?? null,
      })
    } catch {
      // 切层时图纸可能尚未进缓存，不能把「楼层图纸尚未加载」抛到控制台。
    }
  }
  return marks
}

export { COLUMN_SIZE_M }
