/**
 * 幕墙和裙房的近景着色细节。只有字符串，不 import three。
 * 首屏包里的 materials.ts / podiumArcFins.ts / podiumArcade.ts 保持原来的着色器，
 * 这里的片段在首帧之后由 apply.ts 接到同一批材质上。
 */

export interface DetailShader {
  uniforms: Record<string, unknown>
  vertexShader: string
  fragmentShader: string
}

export type DetailCompile = (shader: DetailShader) => void

/** 接上细节之后的幕墙缓存键。box-projected-env/plan.ts 的幕墙名单里要有它。 */
export const CURTAIN_DETAIL_KEY = 'twin-curtain-v4-detail'
export const ARC_FIN_DETAIL_KEY = 'twin-podium-arc-fin-v2'
export const ARCADE_COLUMN_DETAIL_KEY = 'twin-arcade-col-v2'

// materials.ts 幕墙片段里的三处原文。对不上就不接细节，幕墙保持首屏那一版。
const UNIFORM_ANCHOR = 'uniform float uDayGlass;'
const LINE_ANCHOR = 'float line = max(gasket.x, gasket.y * 0.25);'
const GRID_ANCHOR = 'gl_FragColor.rgb = mix(gl_FragColor.rgb, uGrid, line * uLine);'

const CURTAIN_PRELUDE = `
       vec3 tdView = normalize(vTwinPos - cameraPosition);
       // 视线在墙面里的斜率。玻璃后面 d 米处的东西，在墙面坐标里平移 tdSlope * d。
       vec2 tdSlope = ((ax >= az) ? tdView.zy : tdView.xy) / max(abs(dot(tdView, nrm)), 0.18);
       // 一格窗小到接近一个像素时整套细节淡出，远景不闪。屋面和檐底不画。
       float tdFade = (1.0 - smoothstep(0.16, 0.62, aa.x)) * step(ay, 0.5);`

const CURTAIN_APPLY = `
       if (tdFade > 0.01) {
         vec2 tdCell = guv + vec2(0.007);
         float tdRoom = fract(sin(dot(floor(tdCell / 4.2), vec2(41.31, 17.73))) * 29183.13);
         float tdStorey = fract(tdCell.y / 4.2);
         float tdFresnel = pow(1.0 - clamp(abs(dot(tdView, nrm)), 0.0, 1.0), 2.8);
         // 玻璃后 2.35 m 的吊顶灯带。按视线斜率取样，转镜头时灯带相对窗框错动。
         vec2 tdDeep = fract((tdCell + tdSlope * 2.35) / vec2(1.4, 4.2));
         float tdLed = smoothstep(0.64, 0.92, tdDeep.y) * (1.0 - smoothstep(0.07, 0.23, abs(tdDeep.x - 0.5)));
         if (uDayGlass > 0.5) {
           // 贴着玻璃的卷帘：三成房间放到一半，其余收在顶上。
           float tdBlindY = fract((tdCell.y + tdSlope.y * 0.11) / 4.2);
           float tdBlind = step(mix(0.58, 1.0, step(0.30, tdRoom)), tdBlindY) * step(tdBlindY, 0.93);
           float tdDesk = (1.0 - smoothstep(0.12, 0.36, tdDeep.y)) * 0.24;
           vec3 tdInside = mix(vec3(0.16, 0.20, 0.25) * (1.0 - tdDesk), vec3(0.98, 0.91, 0.78), tdLed * step(0.28, tdRoom) * 0.46);
           tdInside = mix(tdInside, vec3(0.74, 0.77, 0.80), tdBlind * 0.58);
           // 少数开启扇反光略亮。
           float tdPane = fract(sin(dot(floor(tdCell / vec2(1.4, 4.3)), vec2(12.9898, 78.233))) * 43758.55);
           float tdAwning = step(0.87, tdPane) * step(0.26, tdStorey) * step(tdStorey, 0.88);
           // 正对着看得进去，掠射角只剩反射。
           gl_FragColor.rgb = gl_FragColor.rgb * (1.0 + tdAwning * 0.08 * tdFade)
             + tdInside * (1.0 - tdFresnel * 0.78) * tdFade * 0.34;
           // 窗框内侧一圈压暗，玻璃读成嵌在框里。
           float tdCavity = (1.0 - smoothstep(0.02, 0.11, edge.x)) * 0.14 + (1.0 - smoothstep(0.02, 0.13, edge.y)) * 0.10;
           gl_FragColor.rgb *= 1.0 - tdCavity * tdFade;
         } else if (uTwinLitRooms > 0.5) {
           // 夜景：六成房间亮灯，其余压暗。白模不走这一支。
           float tdLit = step(0.38, tdRoom) * step(0.18, tdStorey) * step(tdStorey, 0.92);
           vec3 tdWarm = mix(vec3(0.05, 0.09, 0.16), vec3(0.96, 0.85, 0.66), 0.38 + tdLed * 0.62);
           vec3 tdNight = mix(gl_FragColor.rgb * 0.62, gl_FragColor.rgb * 0.75 + tdWarm * 0.44, tdLit * (1.0 - tdFresnel * 0.5));
           gl_FragColor.rgb = mix(gl_FragColor.rgb, tdNight, tdFade);
         }
       }
       `

/**
 * 在首屏那版幕墙片段上接室内视差、卷帘和夜间亮窗。
 * 三处原文任意一处找不到就返回 null。
 */
export function curtainDetailFragment(fragment: string): string | null {
  if (!fragment.includes(UNIFORM_ANCHOR) || !fragment.includes(LINE_ANCHOR) || !fragment.includes(GRID_ANCHOR)) {
    return null
  }
  return fragment
    .replace(UNIFORM_ANCHOR, `${UNIFORM_ANCHOR}\nuniform float uTwinLitRooms;`)
    .replace(LINE_ANCHOR, `${LINE_ANCHOR}${CURTAIN_PRELUDE}`)
    .replace(GRID_ANCHOR, `${CURTAIN_APPLY}${GRID_ANCHOR}`)
}

/** 先跑首屏那版 onBeforeCompile，再接细节。接不上时着色器就是首屏那版。 */
export function curtainDetailCompile(base: DetailCompile, litRooms: { value: number }): DetailCompile {
  return (shader) => {
    base(shader)
    const next = curtainDetailFragment(shader.fragmentShader)
    if (next == null) return
    shader.uniforms.uTwinLitRooms = litRooms
    shader.fragmentShader = next
  }
}

/**
 * 按世界高度压暗的两段接触阴影：`low` 段从 0 米往上淡出，`high` 段往上渐深。
 * 裙房弧面铝翅和柱廊圆柱都是实例网格，世界高度要乘上实例矩阵。
 */
export function heightShadeCompile(
  name: string,
  low: { from: number; to: number; depth: number },
  high: { from: number; to: number; depth: number },
): DetailCompile {
  const f = (value: number) => value.toFixed(3)
  return (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float ${name};`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
       #ifdef USE_INSTANCING
         ${name} = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;
       #else
         ${name} = (modelMatrix * vec4(transformed, 1.0)).y;
       #endif`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float ${name};`)
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
       float ${name}Low = (1.0 - smoothstep(${f(low.from)}, ${f(low.to)}, ${name})) * ${f(low.depth)};
       float ${name}High = smoothstep(${f(high.from)}, ${f(high.to)}, ${name}) * ${f(high.depth)};
       gl_FragColor.rgb *= 1.0 - max(${name}Low, ${name}High);`,
      )
  }
}

/** 弧面铝翅：窗台以下和檐口底下各压一段。 */
export const arcFinDetailCompile = heightShadeCompile(
  'vArcFinWorldY',
  { from: 5.2, to: 6.0, depth: 0.14 },
  { from: 9.8, to: 11.45, depth: 0.26 },
)

/** 柱廊圆柱：柱脚和柱头。 */
export const arcadeColumnDetailCompile = heightShadeCompile(
  'vColWorldY',
  { from: 0.05, to: 0.95, depth: 0.2 },
  { from: 4.2, to: 5.2, depth: 0.24 },
)
