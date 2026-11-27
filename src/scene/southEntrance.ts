import { BoxGeometry, Color, Float32BufferAttribute, Matrix4, Object3D, PlaneGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BufferGeometry } from 'three'
import {
  EAST_CANTILEVER_SOFFIT_T_M,
  EAST_LOWER_TOP_M,
  SOUTH_CANOPY_SOFFIT_H_M,
  SOUTH_LOBBY_WEST,
  SOUTH_LOBBY_EAST,
  SOUTH_LOBBY_SLOPE,
  SOUTH_SCREEN_EAST_X,
  SOUTH_SCREEN_RECESS_M,
  eastCantileverUndercroftBackOutline,
  eastLowerOutline,
  eastUpperOutline,
  podiumOutline,
} from './massing'
import { PODIUM_ARCADE_HEIGHT_M, podiumSpandrelOutline } from './podiumArcadePlan'
import { stampStoneWallUv } from './stoneUv'

/**
 * T139 南入口雨棚：在已合东楼外壳上局部加建，不改 EAST_CANTILEVER_M / 底空顶板厚度。
 * 世界 +Z 向南。雨棚从下层南墙伸出，并越过上层南缘，好让 ?cam=photo1 / 总览能读出体量。
 */
export { SOUTH_CANOPY_SOFFIT_H_M }
export const SOUTH_CANOPY_T_M = 0.85
export const SOUTH_CANOPY_DEPTH_M = 10.2
export const SOUTH_CANOPY_BAY_INNER_M = 18.8
export const SOUTH_CANOPY_PIER_W_M = 4.0
export const SOUTH_CANOPY_WEST_MARGIN_M = 2.2
export const SOUTH_CANOPY_PIER_DEPTH_M = 4.6
export const SOUTH_CANOPY_STRIP_SPACING_M = 1.65
export const SOUTH_CANOPY_STRIP_W_M = 0.035
export const SOUTH_CANOPY_STRIP_DROP_M = 0.024
export const SOUTH_CANOPY_STRIP_MARGIN_M = 0.45
export const SOUTH_ENTRANCE_STEP_COUNT = 3
export const SOUTH_ENTRANCE_STEP_RISE_M = 0.14
export const SOUTH_ENTRANCE_STEP_TREAD_M = 0.92
export const SOUTH_ENTRANCE_STEP_OVERLAP_M = 0.7

export interface SouthEntranceLayout {
  lowerSouthZ: number
  upperSouthZ: number
  lowerEastX: number
  lowerWestX: number
  canopyWestX: number
  canopyEastX: number
  canopyNorthZ: number
  canopySouthZ: number
  canopyWidth: number
  soffitY: number
  canopyTopY: number
  pierWest: { x0: number; x1: number; z0: number; z1: number }
  pierEast: { x0: number; x1: number; z0: number; z1: number }
  bayWestX: number
  bayEastX: number
  midTopY: number
  midSouthZ: number
  midNorthZ: number
  window: { x0: number; x1: number; y0: number; y1: number; z: number }
  glass: { x0: number; x1: number; y0: number; y1: number; z: number }
  landing: { x0: number; x1: number; z0: number; z1: number; y: number; h: number }
  steps: Array<{ x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }>
}

export function southEntranceLayout(): SouthEntranceLayout {
  const lower = eastLowerOutline()
  const upper = eastUpperOutline()
  const lowerSouth = lower.filter(([, z]) => z > 80)
  const lowerSouthZ = Math.max(...lower.map(([, z]) => z))
  const upperSouthZ = Math.max(...upper.map(([, z]) => z))
  const lowerEastX = Math.max(...lowerSouth.map(([x]) => x))
  const lowerWestX = Math.min(...lowerSouth.map(([x]) => x))
  const canopyWidth = SOUTH_CANOPY_BAY_INNER_M + SOUTH_CANOPY_PIER_W_M * 2
  const canopyWestX = lowerWestX + SOUTH_CANOPY_WEST_MARGIN_M
  const canopyEastX = canopyWestX + canopyWidth
  const canopyNorthZ = lowerSouthZ
  const canopySouthZ = lowerSouthZ + SOUTH_CANOPY_DEPTH_M
  const soffitY = SOUTH_CANOPY_SOFFIT_H_M
  const canopyTopY = soffitY + SOUTH_CANOPY_T_M
  const bayWestX = canopyWestX + SOUTH_CANOPY_PIER_W_M
  const bayEastX = canopyEastX - SOUTH_CANOPY_PIER_W_M
  const pierZ1 = lowerSouthZ + SOUTH_CANOPY_PIER_DEPTH_M
  const midTopY = EAST_LOWER_TOP_M - EAST_CANTILEVER_SOFFIT_T_M - 0.12
  const midSouthZ = upperSouthZ
  const midNorthZ = lowerSouthZ + 0.12
  const jambInset = 1.05
  const window = {
    x0: bayWestX + 0.85,
    x1: bayEastX - 0.85,
    y0: canopyTopY + 0.5,
    y1: midTopY - 2.2,
    z: midSouthZ - 0.8,
  }
  const landingH = 0.1
  const forecourtY = 0.14
  const landingY = forecourtY + SOUTH_ENTRANCE_STEP_COUNT * SOUTH_ENTRANCE_STEP_RISE_M - landingH
  const stepRise = SOUTH_ENTRANCE_STEP_RISE_M
  const stepTread = SOUTH_ENTRANCE_STEP_TREAD_M
  const topZ0 = canopySouthZ - SOUTH_ENTRANCE_STEP_OVERLAP_M
  // Photo 17: the top tread passes both jambs, and each lower tread returns around its sides.
  const landingWest = canopyWestX + jambInset
  const landingEast = canopyEastX - jambInset
  const steps = Array.from({ length: SOUTH_ENTRANCE_STEP_COUNT }, (_, i) => {
    const level = SOUTH_ENTRANCE_STEP_COUNT - i
    const y1 = forecourtY + level * stepRise
    const z0 = topZ0 + i * stepTread
    const z1 = topZ0 + (i + 1) * stepTread
    return { x0: landingWest - i * stepTread, x1: landingEast + i * stepTread, z0, z1, y0: 0.04, y1 }
  })
  const landingZ1 = steps[0]?.z0 ?? topZ0
  return {
    lowerSouthZ,
    upperSouthZ,
    lowerEastX,
    lowerWestX,
    canopyWestX,
    canopyEastX,
    canopyNorthZ,
    canopySouthZ,
    canopyWidth,
    soffitY,
    canopyTopY,
    pierWest: { x0: canopyWestX + jambInset, x1: bayWestX, z0: lowerSouthZ, z1: pierZ1 },
    pierEast: { x0: bayEastX, x1: canopyEastX - jambInset, z0: lowerSouthZ, z1: pierZ1 },
    bayWestX,
    bayEastX,
    midTopY,
    midSouthZ,
    midNorthZ,
    window,
    glass: {
      x0: SOUTH_LOBBY_WEST[0] + 0.08,
      x1: SOUTH_LOBBY_EAST[0] - 0.08,
      y0: landingY + landingH,
      y1: soffitY - 0.65,
      z: SOUTH_LOBBY_WEST[1] + 0.15,
    },
    landing: {
      x0: landingWest,
      x1: landingEast,
      z0: SOUTH_LOBBY_EAST[1],
      z1: landingZ1,
      y: landingY,
      h: landingH,
    },
    steps,
  }
}

function boxAt(width: number, height: number, depth: number, cx: number, cy: number, cz: number, stampH: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth)
  geometry.translate(cx, height / 2, cz)
  stampStoneWallUv(geometry, stampH)
  geometry.translate(0, cy - height / 2, 0)
  return geometry
}

/** 石材外皮：雨棚板、墙墩、窗套、浅台阶与凹槽铺装，合并成一条绘制。 */
export function buildSouthEntranceStoneGeometry(layout = southEntranceLayout()): BufferGeometry {
  const parts: BufferGeometry[] = []
  const {
    canopyWestX,
    canopyEastX,
    canopyNorthZ,
    canopySouthZ,
    canopyWidth,
    soffitY,
    canopyTopY,
    pierWest,
    pierEast,
    midTopY,
    midSouthZ,
    midNorthZ,
    window,
    landing,
    steps,
  } = layout
  const canopyDepth = canopySouthZ - canopyNorthZ
  const canopy = boxAt(canopyWidth, SOUTH_CANOPY_T_M, canopyDepth, (canopyWestX + canopyEastX) / 2,
    (soffitY + canopyTopY) / 2, (canopyNorthZ + canopySouthZ) / 2, SOUTH_CANOPY_T_M)
  // The stone slab tapers to a thin horizontal fascia at its leading edge (photo 17).
  const vertices = canopy.getAttribute('position')
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getZ(i) > canopySouthZ - 0.01 && vertices.getY(i) > soffitY + 0.01) {
      vertices.setY(i, soffitY + 0.26)
    }
  }
  canopy.computeVertexNormals()
  parts.push(canopy)
  const pierH = soffitY
  for (const pier of [pierWest, pierEast]) {
    parts.push(
      boxAt(pier.x1 - pier.x0, pierH, pier.z1 - pier.z0, (pier.x0 + pier.x1) / 2, pierH / 2, (pier.z0 + pier.z1) / 2, pierH),
    )
  }
  const midH = midTopY - canopyTopY
  const midDepth = midSouthZ - midNorthZ
  const midZ = (midSouthZ + midNorthZ) / 2
  const midY = (midTopY + canopyTopY) / 2
  // 左右窗套 + 上横梁，南立面留出窗洞，避免对下层外壳做 CSG。
  parts.push(
    boxAt(window.x0 - pierWest.x0, midH, midDepth, (pierWest.x0 + window.x0) / 2, midY, midZ, midH),
    boxAt(pierEast.x1 - window.x1, midH, midDepth, (window.x1 + pierEast.x1) / 2, midY, midZ, midH),
  )
  const headH = midTopY - window.y1
  if (headH > 0.05) {
    parts.push(boxAt(window.x1 - window.x0, headH, midDepth, (window.x0 + window.x1) / 2, (window.y1 + midTopY) / 2, midZ, midH))
  }
  const sillH = window.y0 - canopyTopY
  if (sillH > 0.05) {
    parts.push(boxAt(window.x1 - window.x0, sillH, midDepth, (window.x0 + window.x1) / 2, (canopyTopY + window.y0) / 2, midZ, midH))
  }
  parts.push(
    boxAt(
      landing.x1 - landing.x0,
      landing.h,
      landing.z1 - landing.z0,
      (landing.x0 + landing.x1) / 2,
      landing.y + landing.h / 2,
      (landing.z0 + landing.z1) / 2,
      landing.h,
    ),
  )
  for (const step of steps) {
    const h = step.y1 - step.y0
    parts.push(
      boxAt(step.x1 - step.x0, h, step.z1 - step.z0, (step.x0 + step.x1) / 2, (step.y0 + step.y1) / 2, (step.z0 + step.z1) / 2, h),
    )
  }
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i]
    const back = steps[0].z0
    const h = step.y1 - step.y0
    for (const [x0, x1] of [[step.x0, steps[i - 1].x0], [steps[i - 1].x1, step.x1]]) {
      parts.push(boxAt(x1 - x0, h, step.z0 - back, (x0 + x1) / 2, step.y0 + h / 2, (back + step.z0) / 2, h))
    }
  }
  // Finish the exposed end of the arcade beam behind the entrance with the same stone as the jambs.
  const rearZ = SOUTH_LOBBY_EAST[1]
  const ends = podiumSpandrelOutline(podiumOutline()).filter(([, z]) => z === rearZ)
  if (ends.length === 2) {
    const [left, right] = ends.map(([x]) => x).sort((a, b) => a - b)
    const height = soffitY - PODIUM_ARCADE_HEIGHT_M
    const facing = new PlaneGeometry(right - left, height).translate((left + right) / 2, height / 2, rearZ + 0.015)
    stampStoneWallUv(facing, height)
    parts.push(facing.translate(0, PODIUM_ARCADE_HEIGHT_M, 0))
  }
  const merged = mergeGeometries(parts)
  parts.forEach((geometry) => geometry.dispose())
  if (!merged) throw new Error('南入口石材几何为空')
  return merged
}

export function southCanopySoffitStripXs(layout = southEntranceLayout()): number[] {
  const count = Math.floor((layout.canopyWidth - 2 * SOUTH_CANOPY_STRIP_MARGIN_M) / SOUTH_CANOPY_STRIP_SPACING_M) + 1
  const span = (count - 1) * SOUTH_CANOPY_STRIP_SPACING_M
  const start = (layout.canopyWestX + layout.canopyEastX - span) / 2
  return Array.from({ length: count }, (_, i) => start + i * SOUTH_CANOPY_STRIP_SPACING_M)
}

/** 吊顶线脚矩阵，沿进深方向（世界 +Z）一条 InstancedMesh。 */
export function southCanopySoffitStripMatrices(layout = southEntranceLayout()): Matrix4[] {
  const xs = southCanopySoffitStripXs(layout)
  const dummy = new Object3D()
  const y = layout.soffitY - 0.03 - SOUTH_CANOPY_STRIP_DROP_M / 2
  const z = (layout.landing.z0 + layout.canopySouthZ) / 2
  return xs.map((x) => {
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, 0, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    return dummy.matrix.clone()
  })
}

export function southCanopySoffitStripGeometry(layout = southEntranceLayout()): BufferGeometry {
  const depth = layout.canopySouthZ - layout.landing.z0 - SOUTH_CANOPY_STRIP_MARGIN_M * 2
  return new BoxGeometry(SOUTH_CANOPY_STRIP_W_M, SOUTH_CANOPY_STRIP_DROP_M, Math.max(depth, 0.5))
}

// Turn both the glazing and its hardware onto the diagonal F01 lobby wall.
function alignLobbyPane(geometry: BufferGeometry, layout: SouthEntranceLayout) {
  const angle = Math.atan(-SOUTH_LOBBY_SLOPE)
  return geometry.translate(-SOUTH_LOBBY_WEST[0], 0, -layout.glass.z)
    .rotateY(angle).translate(SOUTH_LOBBY_WEST[0], 0, layout.glass.z)
}

export function southEntranceGlassGeometry(layout = southEntranceLayout()): BufferGeometry {
  const { glass } = layout
  const geometry = new BoxGeometry(glass.x1 - glass.x0, glass.y1 - glass.y0, 0.08)
  geometry.translate((glass.x0 + glass.x1) / 2, (glass.y0 + glass.y1) / 2, glass.z)
  return alignLobbyPane(geometry, layout)
}

export function southEntranceWindowGeometry(layout = southEntranceLayout()): BufferGeometry {
  const { window } = layout
  const height = window.y1 - window.y0
  // The canopy and the overhang shelter the upper glass. The low band still sees the open forecourt.
  const geometry = new BoxGeometry(window.x1 - window.x0, height, 0.08, 1, 8, 1)
  const positions = geometry.getAttribute('position')
  const colors = new Float32Array(positions.count * 3)
  const lower = new Color('#829cb4')
  const upper = new Color('#313d49')
  const color = new Color()
  for (let i = 0; i < positions.count; i++) {
    const t = positions.getY(i) / height + 0.5
    color.copy(lower).lerp(upper, Math.max(0, Math.min(1, (t - 0.25) * 8))).toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.translate((window.x0 + window.x1) / 2, (window.y0 + window.y1) / 2, window.z)
  return geometry
}

/** Dark mullions and a transom frame both the recessed lobby doors and the upper window. */
export function southEntranceFrames(layout = southEntranceLayout()): BufferGeometry {
  const parts: BufferGeometry[] = []
  for (const opening of [layout.glass, layout.window]) {
    const width = opening.x1 - opening.x0
    const height = opening.y1 - opening.y0
    const lobby = opening === layout.glass
    const cx = (opening.x0 + opening.x1) / 2
    const z = opening.z + 0.09
    const firstPart = parts.length
    const jambs = lobby
      ? [opening.x0, (opening.x0 + cx - 1.15) / 2, cx - 1.15, cx + 1.15, (cx + 1.15 + opening.x1) / 2, opening.x1]
      : Array.from({ length: 17 }, (_, i) => opening.x0 + width * i / 16)
    for (const x of jambs) {
      parts.push(new BoxGeometry(0.075, height, 0.12).translate(x, opening.y0 + height / 2, z))
    }
    const doorHead = lobby ? 2.65 : height * 0.3
    parts.push(new BoxGeometry(width, 0.09, 0.15).translate(
      opening.x0 + width / 2, opening.y0 + doorHead, z,
    ))
    if (lobby) {
      parts.push(new BoxGeometry(0.055, doorHead, 0.1).translate(cx, opening.y0 + doorHead / 2, z))
      // The paired door sits below a continuous transom between the taller sidelights.
      for (const dx of [-0.15, 0.15]) {
        parts.push(new BoxGeometry(0.04, 0.72, 0.08).translate(
          cx + dx, opening.y0 + 1.12, z + 0.09,
        ))
      }
      for (const part of parts.slice(firstPart)) alignLobbyPane(part, layout)
    }
  }
  const merged = mergeGeometries(parts)!
  parts.forEach(part => part.dispose())
  return merged
}

/** Panel joints are clipped to the stone faces. They stop at jambs, the sill and the lintel. */
export function southEntrancePanelJoints(layout = southEntranceLayout()): BufferGeometry {
  const parts: PlaneGeometry[] = []
  const { pierWest, pierEast, midSouthZ, canopyTopY, soffitY, midTopY, canopyWestX, canopyEastX, canopySouthZ, window } = layout
  const joint = 0.034
  function panelField(x0: number, x1: number, y0: number, y1: number, z: number) {
    const width = x1 - x0
    const height = y1 - y0
    if (width <= 0.1 || height <= 0.1) return
    const cols = Math.max(1, Math.round(width / 1.55))
    for (let i = 1; i < cols; i++) {
      parts.push(new PlaneGeometry(joint, height).translate(x0 + width * i / cols, y0 + height / 2, z + 0.016))
    }
    for (let y = Math.ceil((y0 + 0.03) / 1.15) * 1.15; y < y1 - 0.03; y += 1.15) {
      parts.push(new PlaneGeometry(width, joint).translate(x0 + width / 2, y, z + 0.016))
    }
  }
  for (const pier of [pierWest, pierEast]) panelField(pier.x0, pier.x1, 0, soffitY, pier.z1)
  // Photo 17: crisp vertical stone fascia joints along the front edge of the thick overhanging canopy.
  panelField(canopyWestX + 0.06, canopyEastX - 0.06, soffitY + 0.02, canopyTopY - 0.02, canopySouthZ)
  panelField(pierWest.x0, window.x0, canopyTopY, midTopY, midSouthZ)
  panelField(window.x1, pierEast.x1, canopyTopY, midTopY, midSouthZ)
  panelField(window.x0, window.x1, window.y1, midTopY, midSouthZ)
  panelField(window.x0, window.x1, canopyTopY, window.y0, midSouthZ)
  const back = eastCantileverUndercroftBackOutline()
  panelField(SOUTH_SCREEN_EAST_X, back[0][0], 0.14, EAST_LOWER_TOP_M - 0.05, Math.max(...back.map(([, z]) => z)))
  const merged = mergeGeometries(parts)!
  parts.forEach(part => part.dispose())
  return merged
}

/** The narrow recessed bay is visible even from the south elevation. One mesh carries all its slats. */
export function southScreenGeometry(layout = southEntranceLayout()): BufferGeometry {
  const x = (SOUTH_LOBBY_EAST[0] + SOUTH_SCREEN_EAST_X) / 2
  const width = SOUTH_SCREEN_EAST_X - SOUTH_LOBBY_EAST[0]
  const z = layout.lowerSouthZ - SOUTH_SCREEN_RECESS_M
  const parts = [new BoxGeometry(width, layout.midTopY, 0.06).translate(x, layout.midTopY / 2, z + 0.05)]
  for (let y = 0.24; y < layout.midTopY - 0.1; y += 0.22) {
    parts.push(new BoxGeometry(width, 0.045, 0.16).rotateX(0.3).translate(x, y, z + 0.14))
  }
  const merged = mergeGeometries(parts)!
  parts.forEach(part => part.dispose())
  return merged
}

export function southCanopySoffitPanelGeometry(layout = southEntranceLayout()): BufferGeometry {
  const width = layout.canopyEastX - layout.canopyWestX - 0.08
  const depth = layout.canopySouthZ - layout.landing.z0 - 0.08
  const geometry = new BoxGeometry(width, 0.03, depth)
  geometry.translate((layout.canopyWestX + layout.canopyEastX) / 2, layout.soffitY - 0.015, (layout.landing.z0 + layout.canopySouthZ) / 2)
  return geometry
}
