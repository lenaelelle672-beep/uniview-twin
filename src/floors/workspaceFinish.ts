import { BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  MONITOR_SCREEN_LOCAL,
  MONITOR_SCREEN_SIZE,
  MONITOR_SCREEN_TILT,
} from '../scene/stage/geometry'
import { chairMaterial, deskMaterial, monitorMaterial, slabMaterial } from '../scene/stage/materials'

function preparePart(
  geometry: BufferGeometry,
  hex: string,
  extraShade?: (x: number, y: number, z: number, ny: number) => number,
): BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry
  if (nonIndexed !== geometry) geometry.dispose()
  if (nonIndexed.getAttribute('uv')) nonIndexed.deleteAttribute('uv')
  nonIndexed.computeVertexNormals()

  const pos = nonIndexed.getAttribute('position')
  const nrm = nonIndexed.getAttribute('normal')
  const base = new Color(hex)
  const colors = new Float32Array(pos.count * 3)

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ny = nrm ? nrm.getY(i) : 0

    // 烘焙工业摄影棚级顶点环境光遮蔽（Vertex AO）：底面压暗、近地接触压暗、顶面微提亮
    let ao = 1.0
    if (ny < -0.25) ao *= 0.74
    else if (ny > 0.65) ao *= 1.04
    if (y > 0.01 && y < 0.11) ao *= 0.78 + 0.22 * (y / 0.11)
    if (extraShade) ao *= extraShade(x, y, z, ny)

    colors[i * 3] = Math.min(1, base.r * ao)
    colors[i * 3 + 1] = Math.min(1, base.g * ao)
    colors[i * 3 + 2] = Math.min(1, base.b * ao)
  }
  nonIndexed.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return nonIndexed
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts, false)
  parts.forEach((part) => part.dispose())
  if (!geometry) throw new Error('无法合并工位家具几何')
  geometry.computeBoundingSphere()
  return geometry
}

function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rot?: { rx?: number; ry?: number; rz?: number },
  shade?: (x: number, y: number, z: number, ny: number) => number,
): BufferGeometry {
  const g = new BoxGeometry(w, h, d)
  if (rot?.rx) g.rotateX(rot.rx)
  if (rot?.ry) g.rotateY(rot.ry)
  if (rot?.rz) g.rotateZ(rot.rz)
  g.translate(x, y, z)
  return preparePart(g, hex, shade)
}

function cylPart(
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rot?: { rx?: number; ry?: number; rz?: number },
): BufferGeometry {
  const g = new CylinderGeometry(rTop, rBot, h, segs)
  if (rot?.rx) g.rotateX(rot.rx)
  if (rot?.ry) g.rotateY(rot.ry)
  if (rot?.rz) g.rotateZ(rot.rz)
  g.translate(x, y, z)
  return preparePart(g, hex)
}

export const MONITOR_SCREEN_KEY = 'twin-monitor-screen-v1'

/**
 * 状态屏原来整块平涂实例色，近看是一张色卡。这里只改着色器，几何仍是那只 24 顶点的盒子：
 * 正面画成一块亮着的屏（黑边框、顶栏、左侧导航、右侧卡片列），背面和侧边是深色机壳。
 * 屏幕中间 ±0.5 的范围不画任何东西，保持纯状态色。MonitorSamples 的五块取样面片都在这个范围里
 * （最外到 0.46），告警 / 在线的亮度比不受影响。
 * 材质是全楼共用的 monitorMaterial，进层时本文件才加载，所以这段文本不进首屏包。
 */
export function dressMonitorScreen(material: typeof monitorMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTwinScreen;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         // 盒子每个面有自己的顶点。屏幕正面的法线朝 +Z（后仰之后 z 仍大于 0.9）。
         vTwinScreen = vec3(uv, step(0.5, normal.z));`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTwinScreen;')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
         vec2 tsq = vTwinScreen.xy * 2.0 - 1.0;
         vec2 tsw = fwidth(tsq) + 0.004;
         float tsHead = smoothstep(0.58 - tsw.y, 0.58 + tsw.y, tsq.y);
         float tsNav = (1.0 - smoothstep(-0.62 - tsw.x, -0.62 + tsw.x, tsq.x)) * (1.0 - tsHead);
         float tsSide = smoothstep(0.60 - tsw.x, 0.60 + tsw.x, tsq.x) * (1.0 - tsHead);
         float tsRow = abs(fract((tsq.y + 1.0) * 1.55) - 0.5) * 2.0;
         float tsGap = smoothstep(0.80 - tsw.y * 3.1, 0.80 + tsw.y * 3.1, tsRow);
         vec3 tsUi = mix(gl_FragColor.rgb, vec3(1.0), tsHead * 0.22);
         tsUi *= 1.0 - tsNav * 0.38;
         tsUi = mix(tsUi, mix(tsUi + 0.10, tsUi * 0.74, tsGap), tsSide);
         vec2 tsEdge = abs(tsq);
         float tsBezel = max(
           smoothstep(0.952 - tsw.x, 0.952 + tsw.x, tsEdge.x),
           smoothstep(0.925 - tsw.y, 0.925 + tsw.y, tsEdge.y)
         );
         vec3 tsCase = vec3(0.035, 0.042, 0.055);
         gl_FragColor.rgb = mix(tsCase, mix(tsUi, tsCase, tsBezel), vTwinScreen.z);`,
      )
  }
  material.customProgramCacheKey = () => MONITOR_SCREEN_KEY
  material.needsUpdate = true
}

const deskCavityAO = (x: number, y: number, z: number) =>
  y < 0.70 && Math.abs(x) < 0.58 && Math.abs(z) < 0.28 ? 0.82 : 1.0

function makeFurniture() {
  const deskParts: BufferGeometry[] = [
    // 1. 烘焙地面柔和接触暗影垫（消除工位悬浮感）
    boxPart(1.38, 0.003, 0.66, 0, 0.004, 0, '#96948d', undefined, () => 1),
    boxPart(1.26, 0.003, 0.52, 0, 0.006, -0.02, '#7d7b75', undefined, () => 1),

    // 2. 现代钢制环形斜撑桌架（两侧门字钢腿 + 底部横梁 + 阳极铝调平脚垫 + 双纵梁 + 中央走线槽）
    ...([-0.635, 0.635] as const).flatMap((lx) => [
      boxPart(0.036, 0.70, 0.046, lx, 0.37, -0.27, '#2d3440', { rx: 0.04 }, deskCavityAO),
      boxPart(0.036, 0.70, 0.046, lx, 0.37, 0.27, '#2d3440', { rx: -0.04 }, deskCavityAO),
      boxPart(0.038, 0.028, 0.60, lx, 0.026, 0, '#262c36'),
      boxPart(0.038, 0.032, 0.58, lx, 0.71, 0, '#262c36'),
      cylPart(0.022, 0.025, 0.014, 8, lx, 0.009, -0.27, '#9ba5b4'),
      cylPart(0.022, 0.025, 0.014, 8, lx, 0.009, 0.27, '#9ba5b4'),
    ]),
    boxPart(1.24, 0.034, 0.036, 0, 0.702, -0.18, '#282f3a', undefined, deskCavityAO),
    boxPart(1.24, 0.034, 0.036, 0, 0.702, 0.16, '#282f3a', undefined, deskCavityAO),
    // 桌下中央金属过线桥架槽 + 桌面铝合金穿线盒盖
    boxPart(1.14, 0.062, 0.11, 0, 0.668, -0.24, '#212730', undefined, deskCavityAO),
    boxPart(0.28, 0.005, 0.046, 0, 0.754, -0.275, '#8691a0'),

    // 3. 双材质倒角超薄桌面（深灰内缩斜切底衬 + 雅白哑光科技台面 + 原木色前缘人体工学护腕边）
    boxPart(1.36, 0.016, 0.66, 0, 0.726, 0, '#2a313b'),
    boxPart(1.40, 0.018, 0.666, 0, 0.743, -0.016, '#efeee9'),
    boxPart(1.40, 0.018, 0.034, 0, 0.743, 0.333, '#cab08b'),

    // 4. 窄边框阳极氧化铝吸音磨砂屏风（高度严格控在 0.955m 以下，绝不遮挡 1.02m 状态屏）
    boxPart(1.36, 0.182, 0.020, 0, 0.848, -0.336, '#bdc6d0'),
    boxPart(1.35, 0.042, 0.022, 0, 0.926, -0.336, '#d7e0ea'),
    boxPart(1.38, 0.014, 0.028, 0, 0.954, -0.336, '#798494'),
    boxPart(0.016, 0.205, 0.028, -0.684, 0.854, -0.336, '#798494'),
    boxPart(0.016, 0.205, 0.028, 0.684, 0.854, -0.336, '#798494'),

    // 5. 压铸铝气动悬臂显示器支架 + 超窄深空灰显示器背壳与 VESA 轴座
    boxPart(0.075, 0.016, 0.075, -0.11, 0.758, -0.28, '#687382'),
    cylPart(0.017, 0.019, 0.21, 10, -0.11, 0.86, -0.28, '#778292'),
    boxPart(0.14, 0.024, 0.032, -0.055, 0.96, -0.258, '#8590a0', { ry: 0.36 }),
    boxPart(0.09, 0.08, 0.022, 0, 1.01, -0.242, '#5c6675', { rx: MONITOR_SCREEN_TILT }),
    boxPart(
      MONITOR_SCREEN_SIZE.w + 0.024,
      MONITOR_SCREEN_SIZE.h + 0.024,
      0.015,
      MONITOR_SCREEN_LOCAL.x,
      MONITOR_SCREEN_LOCAL.y + 0.016 * Math.sin(-MONITOR_SCREEN_TILT),
      MONITOR_SCREEN_LOCAL.z - 0.016 * Math.cos(-MONITOR_SCREEN_TILT),
      '#1d232c',
      { rx: MONITOR_SCREEN_TILT },
    ),

    // 6. 专业办公外设：深灰毛毡桌垫 + 银铝超薄键盘/深色键帽区 + 无线鼠标 + 企业级 IP 话机 + 悬吊式小型工作站主机
    boxPart(0.68, 0.004, 0.27, 0.04, 0.754, 0.11, '#2b313a'),
    boxPart(0.35, 0.009, 0.118, -0.02, 0.759, 0.11, '#cfd5de', { rx: 0.05 }),
    boxPart(0.325, 0.004, 0.092, -0.02, 0.765, 0.112, '#29303a', { rx: 0.05 }),
    boxPart(0.058, 0.018, 0.098, 0.24, 0.762, 0.115, '#2d343f'),
    // 左侧企业 IP 电话（匹配数据层每席 1 台 PC + 1 部 IP 话机）
    boxPart(0.165, 0.032, 0.185, -0.46, 0.768, -0.10, '#242a34', { rx: 0.18, ry: 0.28 }),
    boxPart(0.042, 0.022, 0.175, -0.50, 0.788, -0.10, '#191e25', { rx: 0.18, ry: 0.28 }),
    boxPart(0.075, 0.005, 0.052, -0.43, 0.786, -0.12, '#6289ad', { rx: 0.18, ry: 0.28 }),
    // 右侧桌下悬吊式精密工作站主机（离地悬装，更显现代整洁）
    boxPart(0.155, 0.33, 0.35, 0.49, 0.51, -0.06, '#232933', undefined, deskCavityAO),
    boxPart(0.159, 0.31, 0.012, 0.49, 0.51, 0.116, '#394250'),
  ]

  // 7. 仿生人体工学网布座椅（真五爪压铸铝星形底座 + 5 组双轮滚轮 + 气压棒 + 瀑布前缘座垫 + S 型曲面网背 + Y 型背部外骨骼龙骨 + 3D 扶手）
  const chairParts: BufferGeometry[] = [
    cylPart(0.24, 0.26, 0.003, 14, 0, 0.005, 0.62, '#82807a'),
    cylPart(0.024, 0.028, 0.33, 10, 0, 0.23, 0.62, '#343c47'),
    cylPart(0.038, 0.042, 0.07, 10, 0, 0.10, 0.62, '#5c6675'),
    boxPart(0.17, 0.052, 0.19, 0, 0.405, 0.62, '#20262f'),
  ]
  for (let s = 0; s < 5; s += 1) {
    const ang = (s / 5) * Math.PI * 2 + Math.PI / 5
    const sin = Math.sin(ang)
    const cos = Math.cos(ang)
    chairParts.push(
      boxPart(0.034, 0.026, 0.28, sin * 0.14, 0.062, 0.62 + cos * 0.14, '#727d8c', {
        rx: 0.10,
        ry: ang,
      }),
      cylPart(0.024, 0.024, 0.030, 8, sin * 0.275, 0.026, 0.62 + cos * 0.275, '#1d222a', {
        rz: Math.PI / 2,
        ry: ang,
      }),
    )
  }
  // 瀑布曲面座垫与两侧包边
  chairParts.push(
    boxPart(0.46, 0.044, 0.40, 0, 0.456, 0.62, '#29323e', undefined, (_x, _y, z) => (z > 0.74 ? 0.84 : 1.0)),
    boxPart(0.45, 0.038, 0.065, 0, 0.446, 0.405, '#252d38', { rx: 0.32 }),
    boxPart(0.028, 0.050, 0.41, -0.235, 0.462, 0.615, '#3b4656'),
    boxPart(0.028, 0.050, 0.41, 0.235, 0.462, 0.615, '#3b4656'),
    // 双段 S 型贴背曲面网布靠背 + 银灰 Y 型仿生龙骨外支架
    boxPart(0.42, 0.21, 0.028, 0, 0.60, 0.825, '#2d3745', { rx: 0.11 }),
    boxPart(0.44, 0.24, 0.028, 0, 0.815, 0.845, '#313c4b', { rx: -0.07 }),
    boxPart(0.46, 0.024, 0.036, 0, 0.942, 0.835, '#414d5e'),
    boxPart(0.052, 0.32, 0.026, 0, 0.59, 0.852, '#6f7b8b', { rx: 0.08 }),
    boxPart(0.18, 0.024, 0.024, -0.085, 0.80, 0.865, '#788494', { rz: 0.52 }),
    boxPart(0.18, 0.024, 0.024, 0.085, 0.80, 0.865, '#788494', { rz: -0.52 }),
    boxPart(0.24, 0.055, 0.024, 0, 0.63, 0.846, '#232b36'),
    // 左右悬臂式 3D 扶手
    ...([-0.258, 0.258] as const).flatMap((ax) => [
      boxPart(0.028, 0.18, 0.036, ax, 0.545, 0.67, '#5d6776', { rx: -0.14 }),
      boxPart(0.062, 0.020, 0.23, ax, 0.638, 0.62, '#1e242d'),
    ]),
  )

  const desk = mergeParts(deskParts)
  const chair = mergeParts(chairParts)

  // Keep the screen's exact size, angle and status material. Only the body responds to lighting.
  const { w, h, d } = MONITOR_SCREEN_SIZE
  const { x, y, z } = MONITOR_SCREEN_LOCAL
  const monitor = new BoxGeometry(w, h, d).rotateX(MONITOR_SCREEN_TILT).translate(x, y, z)

  const deskFinish = deskMaterial.clone()
  deskFinish.name = 'F12DeskFinish'
  deskFinish.color.set('white')
  deskFinish.vertexColors = true
  deskFinish.roughness = 0.44
  deskFinish.metalness = 0.14
  deskFinish.envMapIntensity = 0.65

  const chairFinish = chairMaterial.clone()
  chairFinish.name = 'F12ChairFinish'
  chairFinish.color.set('white')
  chairFinish.vertexColors = true
  chairFinish.roughness = 0.62
  chairFinish.metalness = 0.12
  chairFinish.envMapIntensity = 0.5

  const floor = slabMaterial.clone()
  floor.name = 'WorkspaceCarpetSlab'
  floor.color.set('#d5d3cc')
  floor.roughness = 0.82
  floor.metalness = 0.03
  floor.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSlabWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vSlabWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSlabWorld;')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
         vec2 tileCoord = vSlabWorld.xz / 0.60;
         vec2 tileId = floor(tileCoord + vec2(0.003));
         vec2 tileFr = fract(tileCoord);
         vec2 tileEdge = min(tileFr, 1.0 - tileFr);
         float tileAA = max(max(fwidth(tileCoord.x), fwidth(tileCoord.y)), 0.003);
         float fade = 1.0 - smoothstep(0.18, 0.65, tileAA);
         float checker = mod(tileId.x + tileId.y, 2.0);
         float seam = (1.0 - smoothstep(0.0, tileAA * 1.3 + 0.014, min(tileEdge.x, tileEdge.y))) * 0.042;
         float weave = (checker - 0.5) * 0.024;
         gl_FragColor.rgb *= 1.0 + (weave - seam) * fade;`,
      )
  }
  floor.customProgramCacheKey = () => 'twin-carpet-slab-v2'
  dressMonitorScreen(monitorMaterial)
  return { desk, chair, monitor, deskFinish, chairFinish, floor }
}

let furniture: ReturnType<typeof makeFurniture> | undefined

export function workspaceFinish(floorId: string) {
  if (!floorId) return undefined
  return furniture ??= makeFurniture()
}

export function workspaceMonitor(floorId: string) {
  return workspaceFinish(floorId)?.monitor ?? new BoxGeometry(
    MONITOR_SCREEN_SIZE.w,
    MONITOR_SCREEN_SIZE.h,
    MONITOR_SCREEN_SIZE.d,
  ).rotateX(MONITOR_SCREEN_TILT).translate(MONITOR_SCREEN_LOCAL.x, MONITOR_SCREEN_LOCAL.y, MONITOR_SCREEN_LOCAL.z)
}
