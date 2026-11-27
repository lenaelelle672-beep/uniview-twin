/**
 * 单层展台：进了地上某一层之后，只留这一层的室内，
 * 脚下换成一块干净的台面，楼体、园区和远景在出图时不画。
 * 这里只放数和纯函数，不引 three。
 */

export type StudioMode = 'day' | 'night' | 'model'

/** 楼板下面那圈底座的厚度。 */
export const STUDIO_PLINTH_M = 1.4

/** 台面从零淡到实的时间。 */
export const STUDIO_FADE_MS = 380

/** 台面这张方片的半边长。镜头远裁面是 2400。 */
export const STUDIO_GROUND_HALF_M = 2200

/** 接触阴影贴图的边长（像素）和四周留的边（米）。 */
export const STUDIO_SHADOW_PX = 512
export const STUDIO_SHADOW_MARGIN_M = 18

/** 出图时不画的场景根节点。名字对不上就照旧画出来，不会把功能藏掉。 */
export const STUDIO_HIDDEN_NAMES: readonly string[] = [
  'Buildings',
  'TowerFins',
  'TreeLod',
  'FloorStencilCaps',
  'CampusContextRealism',
]

/**
 * 庭院细部和总览云各有一道打包门禁，按整名查分包文本。
 * 这里只认前缀，分包里不出现它们的整名。
 */
export const STUDIO_HIDDEN_PREFIXES: readonly string[] = ['PodiumCourt', 'OverviewCloud']

export function studioHidesName(name: string): boolean {
  if (!name) return false
  if (STUDIO_HIDDEN_NAMES.includes(name)) return true
  return STUDIO_HIDDEN_PREFIXES.some((prefix) => name.startsWith(prefix))
}

export interface StudioPalette {
  /** 地平线那头的颜色，跟清屏色同一个十六进制。 */
  horizon: string
  /** 楼层脚下的台面色。 */
  base: string
  /** 台面细格线。 */
  line: string
  lineAlpha: number
  /** 楼板下的底座。 */
  plinth: string
  /** 接触阴影最深处压暗多少。 */
  shade: number
  /** 阴影顺着日照偏出去的量（米，x / z）。 */
  shadowShift: [number, number]
  /**
   * 主光留几成。楼上各层收掉之后，这一层是敞着晒的，
   * 白天的直射加上曝光会把浅色地面和墙晒成一片白。
   */
  key: number
}

export const STUDIO_PALETTE: Record<StudioMode, StudioPalette> = {
  day: {
    horizon: '#bdd2e6',
    base: '#d6dee8',
    line: '#7f95ad',
    lineAlpha: 0.5,
    plinth: '#566170',
    shade: 0.42,
    shadowShift: [0.95, -0.74],
    key: 0.1,
  },
  night: {
    horizon: '#07111c',
    base: '#111c29',
    line: '#4a6686',
    lineAlpha: 0.42,
    plinth: '#1d2836',
    shade: 0.6,
    shadowShift: [0, 0],
    key: 1,
  },
  model: {
    horizon: '#000000',
    base: '#141414',
    line: '#5a5a5a',
    lineAlpha: 0.3,
    plinth: '#2c2c2c',
    shade: 0.6,
    shadowShift: [0, 0],
    key: 0.12,
  },
}

export function studioMode(presentation: string, dayNight: string): StudioMode {
  if (presentation === 'model') return 'model'
  return dayNight === 'night' ? 'night' : 'day'
}

/** 本地存储里的开关键。值是 site 时进层照旧留着楼体和园区。 */
export const STUDIO_PREFERENCE_KEY = 'twinFloorStage'

/**
 * 哪一层上展台。只管地上单层；B1 进层时园区本来就已经收掉。
 * preference 是本地存储里那个开关的值。
 */
export function studioFloor(view: string, selectedFloor: string | null, preference: string | null): string | null {
  if (view !== 'floor' || !selectedFloor) return null
  if (!/^F([1-9]|1\d|2[0-2])$/.test(selectedFloor)) return null
  if (preference === 'site') return null
  return selectedFloor
}

export interface StudioBounds {
  cx: number
  cz: number
  w: number
  d: number
  /** 轮廓外接矩形的长边的一半。台面的渐变和格线按它缩放。 */
  reach: number
}

export function studioBounds(outline: ReadonlyArray<readonly [number, number]>): StudioBounds | null {
  if (outline.length < 3) return null
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const [x, z] of outline) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  const w = maxX - minX
  const d = maxZ - minZ
  if (!(w > 0) || !(d > 0)) return null
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w, d, reach: Math.max(w, d) / 2 }
}

export interface ShadowLayout {
  /** 贴图左上角对应的世界 x / z。 */
  x0: number
  z0: number
  /** 贴图盖住的边长（米）。 */
  span: number
  /** 每米多少像素。 */
  scale: number
}

/** 接触阴影贴图是一张正方形，盖住轮廓再留一圈边，四周糊开的影子不会被切掉。 */
export function shadowLayout(bounds: StudioBounds): ShadowLayout {
  const span = bounds.reach * 2 + STUDIO_SHADOW_MARGIN_M * 2
  return {
    x0: bounds.cx - span / 2,
    z0: bounds.cz - span / 2,
    span,
    scale: STUDIO_SHADOW_PX / span,
  }
}

/** 淡入进度，0 到 1。按开始淡入之后过了多少毫秒算，帧隔得再开也到得了 1。 */
export function studioFadeLevel(elapsedMs: number): number {
  if (!(elapsedMs > 0)) return 0
  return Math.min(1, elapsedMs / STUDIO_FADE_MS)
}

/** 视线落点离楼层轮廓外接矩形多远以内，算镜头已经对着这一层（米）。 */
export const STUDIO_AIM_MARGIN_M = 10

/**
 * 镜头是不是已经对着这一层：视线和楼板所在的水平面相交，交点落在楼层范围里。
 * 从炸开的总览进层时，镜头还看着炸开后的高处，交点在楼外很远，这时不上台面。
 * 近景看工位时交点就在工位上，算对着。平视和仰视没有交点，不算。
 */
export function studioAimed(
  eye: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  elevation: number,
  bounds: StudioBounds,
): boolean {
  if (!(dir.y < -1e-3)) return false
  const t = (elevation - eye.y) / dir.y
  if (!(t > 0) || !Number.isFinite(t)) return false
  const x = eye.x + dir.x * t
  const z = eye.z + dir.z * t
  return (
    Math.abs(x - bounds.cx) <= bounds.w / 2 + STUDIO_AIM_MARGIN_M &&
    Math.abs(z - bounds.cz) <= bounds.d / 2 + STUDIO_AIM_MARGIN_M
  )
}

/**
 * 室内盒投影没接上时（工位炸开、被关掉、还没挂上），室内材质吃的是整片天空的环境光，
 * 敞着的楼层会发白。这时把环境光压到这个倍数，炸开前后是同一个明度。
 */
export const STUDIO_ENV_UNBOXED = 0.25

export function studioEnvScale(boxed: boolean, level: number): number {
  if (boxed) return 1
  return 1 + (STUDIO_ENV_UNBOXED - 1) * studioEase(level)
}

/** 淡入到 level 时主光的倍数：从原样渐到 key。 */
export function studioKeyScale(key: number, level: number): number {
  return 1 + (key - 1) * studioEase(level)
}

/** 缓出，淡入末段不顿一下。 */
export function studioEase(level: number): number {
  const t = Math.max(0, Math.min(1, level))
  return 1 - (1 - t) * (1 - t)
}
