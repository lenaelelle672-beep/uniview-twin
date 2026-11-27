import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  CanvasTexture,
  Color,
  LinearFilter,
  MeshLambertMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type Mesh,
  type Object3D,
} from 'three'
import { floorSpec } from '../../data/floors'
import { loadFloorPlan, peekFloorPlan } from '../../floors/loadFloor'
import type { FloorPlan } from '../../floors/types'
import { useTwinStore } from '../../store/store'
import { extrudeUp } from '../extrude'
import {
  STUDIO_GROUND_HALF_M,
  STUDIO_PALETTE,
  STUDIO_PLINTH_M,
  STUDIO_PREFERENCE_KEY,
  STUDIO_SHADOW_PX,
  shadowLayout,
  studioBounds,
  studioEase,
  studioEnvScale,
  studioFadeLevel,
  studioFloor,
  studioAimed,
  studioHidesName,
  studioKeyScale,
  studioMode,
  type StudioBounds,
  type StudioMode,
} from './plan'

const probe = new Vector3()

function swallow(event: { stopPropagation: () => void }) {
  event.stopPropagation()
}

const GROUND_VERTEX = /* glsl */ `
varying vec2 vPlan;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPlan = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

/**
 * 台面：脚下偏亮，往外渐到清屏色，地平线上看不出边。
 * 细格线 5 m、粗格线 25 m，离开楼层就淡掉。接触阴影是一张预先糊好的贴图。
 * 不走色调映射，跟清屏色走同一条路，合成器开没开颜色都对得上。
 */
const GROUND_FRAGMENT = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uHorizon;
uniform vec3 uLine;
uniform float uLineAlpha;
uniform vec2 uCentre;
uniform float uReach;
uniform float uOpacity;
uniform float uShade;
uniform float uShadowOn;
uniform sampler2D uShadow;
uniform vec4 uShadowRect;
varying vec2 vPlan;

float gridLine(vec2 p, float cell) {
  vec2 q = p / cell;
  vec2 g = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), vec2(1e-5));
  return 1.0 - min(min(g.x, g.y), 1.0);
}

void main() {
  float d = distance(vPlan, uCentre);
  vec3 color = mix(uBase, uHorizon, smoothstep(uReach * 0.9, uReach * 4.4, d));
  float near = 1.0 - smoothstep(uReach * 0.8, uReach * 2.8, d);
  float line = max(gridLine(vPlan, 5.0) * 0.4, gridLine(vPlan, 25.0));
  color = mix(color, uLine, line * uLineAlpha * near);
  vec2 uv = (vPlan - uShadowRect.xy) * uShadowRect.zw;
  if (uShadowOn > 0.5 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    color *= 1.0 - uShade * texture2D(uShadow, uv).a;
  }
  gl_FragColor = vec4(color, uOpacity);
  #include <colorspace_fragment>
}
`

function createGroundMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: GROUND_VERTEX,
    fragmentShader: GROUND_FRAGMENT,
    uniforms: {
      uBase: { value: new Color() },
      uHorizon: { value: new Color() },
      uLine: { value: new Color() },
      uLineAlpha: { value: 0 },
      uCentre: { value: new Vector2() },
      uReach: { value: 40 },
      uOpacity: { value: 0 },
      uShade: { value: 0 },
      uShadowOn: { value: 0 },
      uShadow: { value: null },
      uShadowRect: { value: new Vector4(0, 0, 1, 1) },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
  })
}

/**
 * 把楼层轮廓糊成一张接触阴影：一圈宽的软影，再叠一圈贴着底座的深影。
 * 一层只画一次，之后每帧只是一次贴图采样。
 */
function bakeContactShadow(
  outline: ReadonlyArray<readonly [number, number]>,
  bounds: StudioBounds,
  shift: [number, number],
): { texture: CanvasTexture; rect: [number, number, number, number] } | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = STUDIO_SHADOW_PX
  canvas.height = STUDIO_SHADOW_PX
  const context = canvas.getContext('2d')
  if (!context) return null
  const layout = shadowLayout(bounds)
  const trace = () => {
    context.beginPath()
    outline.forEach(([x, z], index) => {
      const px = (x - layout.x0) * layout.scale
      const py = (z - layout.z0) * layout.scale
      if (index === 0) context.moveTo(px, py)
      else context.lineTo(px, py)
    })
    context.closePath()
  }
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#000'
  // 宽软影：顺着日照偏一点。
  context.shadowColor = 'rgba(0,0,0,0.5)'
  context.shadowBlur = 9 * layout.scale
  context.shadowOffsetX = shift[0] * 2.4 * layout.scale
  context.shadowOffsetY = shift[1] * 2.4 * layout.scale
  trace()
  context.fill()
  // 贴边深影。
  context.shadowColor = 'rgba(0,0,0,0.85)'
  context.shadowBlur = 2.2 * layout.scale
  context.shadowOffsetX = shift[0] * layout.scale
  context.shadowOffsetY = shift[1] * layout.scale
  trace()
  context.fill()
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  return { texture, rect: [layout.x0, layout.z0, 1 / layout.span, 1 / layout.span] }
}

function useFloorPlan(floorId: string): FloorPlan | undefined {
  const [loaded, setLoaded] = useState<FloorPlan>()
  const plan = peekFloorPlan(floorId) ?? (loaded?.floorId === floorId ? loaded : undefined)
  useEffect(() => {
    if (plan) return
    let active = true
    void loadFloorPlan(floorId).then(
      (next) => {
        if (active) setLoaded(next)
      },
      () => {
        /* 图纸取不到时室内自己会报，这里只是不画底座 */
      },
    )
    return () => {
      active = false
    }
  }, [floorId, plan])
  return plan
}

/** 场景根下这个节点在展台里画不画。 */
function hiddenInStudio(child: Object3D, previous: Object3D | undefined): boolean {
  if (child.name) return studioHidesName(child.name)
  if (child.type !== 'Group') return false
  // 园区那层壳没有名字，紧跟在 Buildings 后面。
  if (previous?.name === 'Buildings') return true
  // 贴地的接触阴影：一张片加一台正交相机。
  return child.children.some((item) => (item as { isOrthographicCamera?: boolean }).isOrthographicCamera === true)
}

function Stage({ floorId, mode }: { floorId: string; mode: StudioMode }) {
  const invalidate = useThree((state) => state.invalidate)
  const gl = useThree((state) => state.gl)
  const liveScene = useThree((state) => state.scene)
  const plan = useFloorPlan(floorId)
  const spec = floorSpec(floorId)
  const palette = STUDIO_PALETTE[mode]
  const groundRef = useRef<Mesh>(null)
  const plinthRef = useRef<Mesh>(null)
  const level = useRef(0)
  const fadeFrom = useRef(0)
  const parked = useRef<Object3D[]>([])
  const fadeHold = useRef<(() => void) | null>(null)
  const fogKept = useRef<{ fog: { density?: number }; density: number } | null>(null)
  const dimmed = useRef<Array<{ light: { intensity: number }; intensity: number }>>([])
  const bakedFor = useRef<Object3D | null>(null)
  const blocked = useRef<Array<{ object: Object3D; raycast: Object3D['raycast'] }>>([])
  const envKept = useRef<number | null>(null)
  const keyRef = useRef(palette.key)
  keyRef.current = palette.key
  const boundsRef = useRef<StudioBounds | null>(null)

  const groundGeometry = useMemo(() => {
    const geometry = new PlaneGeometry(STUDIO_GROUND_HALF_M * 2, STUDIO_GROUND_HALF_M * 2)
    geometry.rotateX(-Math.PI / 2)
    return geometry
  }, [])
  const groundMaterial = useMemo(() => createGroundMaterial(), [])
  const plinthMaterial = useMemo(() => new MeshLambertMaterial({ transparent: true, opacity: 0 }), [])
  const bounds = useMemo(() => (plan ? studioBounds(plan.outline) : null), [plan])
  boundsRef.current = bounds
  const plinth = useMemo(() => {
    if (!plan || !bounds) return null
    return extrudeUp(plan.outline, STUDIO_PLINTH_M, [], 'top')
  }, [bounds, plan])
  const shadow = useMemo(() => {
    if (!plan || !bounds) return null
    return bakeContactShadow(plan.outline, bounds, palette.shadowShift)
  }, [bounds, palette.shadowShift, plan])

  useLayoutEffect(() => {
    const uniforms = groundMaterial.uniforms
    uniforms.uBase.value.set(palette.base)
    uniforms.uHorizon.value.set(palette.horizon)
    uniforms.uLine.value.set(palette.line)
    uniforms.uLineAlpha.value = palette.lineAlpha
    uniforms.uShade.value = palette.shade
    plinthMaterial.color.set(palette.plinth)
    invalidate()
  }, [groundMaterial, invalidate, palette, plinthMaterial])

  useLayoutEffect(() => {
    const uniforms = groundMaterial.uniforms
    if (bounds) {
      uniforms.uCentre.value.set(bounds.cx, bounds.cz)
      uniforms.uReach.value = bounds.reach
    }
    uniforms.uShadow.value = shadow?.texture ?? null
    uniforms.uShadowOn.value = shadow ? 1 : 0
    if (shadow) uniforms.uShadowRect.value.set(...shadow.rect)
    invalidate()
    return () => {
      uniforms.uShadow.value = null
      uniforms.uShadowOn.value = 0
      shadow?.texture.dispose()
    }
  }, [bounds, groundMaterial, invalidate, shadow])

  useLayoutEffect(() => {
    return () => plinth?.dispose()
  }, [plinth])

  useLayoutEffect(() => {
    window.__twinFloorStudio = { floorId, level: level.current, hidden: 0 }
    invalidate()
    return () => {
      delete window.__twinFloorStudio
    }
  }, [floorId, invalidate])

  useLayoutEffect(() => {
    const held = parked.current
    return () => {
      // 中途卸下时把还没放回去的节点放回去。
      for (const object of held) object.visible = true
      held.length = 0
      for (const item of blocked.current) item.object.raycast = item.raycast
      blocked.current.length = 0
      if (fogKept.current) fogKept.current.fog.density = fogKept.current.density
      fogKept.current = null
      for (const item of dimmed.current) item.light.intensity = item.intensity
      dimmed.current.length = 0
      if (envKept.current != null) liveScene.environmentIntensity = envKept.current
      envKept.current = null
      fadeHold.current?.()
      fadeHold.current = null
      groundGeometry.dispose()
      groundMaterial.dispose()
      plinthMaterial.dispose()
      invalidate()
    }
  }, [groundGeometry, groundMaterial, invalidate, liveScene, plinthMaterial])

  // 室内挂上、镜头也对准了这一层才上台面。
  // 从炸开的总览进层时镜头要先切过来，没对准之前上台面，画面上只有一块空地。
  useFrame(({ scene, camera }) => {
    if (level.current >= 1) return
    if (!boundsRef.current) return
    const interior = scene.children.some((child) => child.name === 'FloorInterior')
    // 等室内的时候不追帧，室内挂上那一帧自己会来。
    if (!interior) return
    const now = performance.now()
    // 镜头还在飞就淡入；已经停住（切镜头、冷启动）就一步到位，不留半透明的中间态。
    const flying = window.__twinCameraRested !== true
    if (!fadeFrom.current) {
      camera.getWorldDirection(probe)
      if (!studioAimed(camera.position, probe, spec.elevation, boundsRef.current)) return
      fadeFrom.current = now
      // 停稳之后的单层不再自己续帧。淡入这一小段走按需帧的持有，松开时它会再补一帧。
      // 续帧分包是独立打的，这里只能走它挂在 window 上的入口。
      if (flying) fadeHold.current = window.__twinDemandFrame?.hold('fit') ?? null
    }
    level.current = flying ? studioFadeLevel(now - fadeFrom.current) : 1
    const shown = studioEase(level.current)
    const solid = level.current >= 1
    groundMaterial.uniforms.uOpacity.value = shown
    groundMaterial.transparent = !solid
    groundMaterial.depthWrite = solid
    plinthMaterial.opacity = shown
    plinthMaterial.transparent = !solid
    plinthMaterial.depthWrite = solid
    // 淡入时排在别的半透明后面画，把楼体和园区一起压下去。
    if (groundRef.current) groundRef.current.renderOrder = solid ? 0 : 60
    if (plinthRef.current) plinthRef.current.renderOrder = solid ? 0 : 61
    if (window.__twinFloorStudio) window.__twinFloorStudio.level = level.current
    if (solid) {
      fadeHold.current?.()
      fadeHold.current = null
    } else if (!fadeHold.current) {
      // 续帧入口还没挂上时自己要下一帧。
      invalidate()
    }
  })

  // 出图前把楼体、园区和远景收起来，雾也撤掉；出完图都放回去。
  // 只在这两步之间动，别处对这些节点的显隐判断、炸开取景记的雾浓度都照旧，点选也不受影响。
  useFrame(({ scene }) => {
    const fog = scene.fog as { density?: number } | null
    if (fog && typeof fog.density === 'number' && level.current > 0) {
      // 台面上只有这一层，远近都该一样清楚。总览的雾会把拉远的楼层罩上一层灰。
      fogKept.current = { fog, density: fog.density }
      fog.density *= 1 - studioEase(level.current)
    }
    const box = window.__twinBoxProjectedEnv
    const envScale = studioEnvScale(box?.on === true && box.mounted === true, level.current)
    if (envScale !== 1) {
      envKept.current = scene.environmentIntensity
      scene.environmentIntensity *= envScale
    }
    const children = scene.children
    const scale = studioKeyScale(keyRef.current, level.current)
    if (scale !== 1) {
      for (const child of children) {
        const light = child as Object3D & { isDirectionalLight?: boolean; intensity: number }
        if (light.isDirectionalLight !== true) continue
        dimmed.current.push({ light, intensity: light.intensity })
        light.intensity *= scale
      }
    }
    if (level.current < 1) return
    const held = parked.current
    let interior: Object3D | null = null
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index]
      if (child.name === 'FloorInterior') interior = child
      if (!hiddenInStudio(child, children[index - 1])) continue
      // 父级隐藏挡不住子网格的射线。收进展台的楼体要让射线直接穿过去，点得到工位。
      if (!blocked.current.some((item) => item.object === child)) {
        blocked.current.push({ object: child, raycast: child.raycast })
        child.raycast = () => false
      }
      if (!child.visible) continue
      child.visible = false
      held.push(child)
    }
    if (window.__twinFloorStudio) window.__twinFloorStudio.hidden = held.length
    // 楼上各层收掉之后影子要重烘一次，不然这一层还罩在整栋楼的旧影子里。
    // 一层只烘一次，烘的时候只有这一层的墙和桌椅在投影。
    if (interior && bakedFor.current !== interior && gl.shadowMap.enabled) {
      bakedFor.current = interior
      gl.shadowMap.needsUpdate = true
    }
  }, 0.5)

  useFrame(({ scene }) => {
    const held = parked.current
    for (const object of held) object.visible = true
    held.length = 0
    if (envKept.current != null) {
      scene.environmentIntensity = envKept.current
      envKept.current = null
    }
    const kept = fogKept.current
    if (kept) {
      kept.fog.density = kept.density
      fogKept.current = null
    }
    for (const item of dimmed.current) item.light.intensity = item.intensity
    dimmed.current.length = 0
  }, 1000)

  const base = spec.elevation - STUDIO_PLINTH_M
  return (
    <group name="FloorStudio">
      <mesh
        ref={groundRef}
        name="FloorStudioGround"
        geometry={groundGeometry}
        material={groundMaterial}
        position={[bounds?.cx ?? 0, base, bounds?.cz ?? 0]}
        frustumCulled={false}
        castShadow={false}
        receiveShadow={false}
        dispose={null}
        // 台面下面的楼体出图时不画，但它还在场景里、还能被点到。
        // 台面接住点击和悬停，不让它们穿到看不见的楼层上去换层。
        onClick={swallow}
        onDoubleClick={swallow}
        onContextMenu={swallow}
        onPointerOver={swallow}
        onPointerMove={swallow}
      />
      {plinth && (
        <mesh
          ref={plinthRef}
          name="FloorStudioPlinth"
          geometry={plinth}
          material={plinthMaterial}
          position={[0, base, 0]}
          castShadow={false}
          receiveShadow={false}
          raycast={() => null}
          dispose={null}
        />
      )}
    </group>
  )
}

function stagePreference(): string | null {
  try {
    return window.localStorage.getItem(STUDIO_PREFERENCE_KEY)
  } catch {
    return null
  }
}

/**
 * 单层展台。跟 DemandLoop 一起晚挂，不进首屏包。
 * 换层时台面不重新淡入；回总览或进 B1 直接撤掉。
 */
export function FloorStudio() {
  const view = useTwinStore((state) => state.view)
  const selectedFloor = useTwinStore((state) => state.selectedFloor)
  const mode = useTwinStore((state) => studioMode(state.presentation, state.dayNight))
  const floorId = studioFloor(view, selectedFloor, stagePreference())
  if (!floorId) return null
  return <Stage floorId={floorId} mode={mode} />
}
