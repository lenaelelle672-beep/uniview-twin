import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  Plane,
  Vector3,
  type Camera,
  type Material,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { useTwinStore } from '../../store/store'
import { curtainMaterial, eastFacadeGlassMaterial } from '../materials'
import { podiumArcFinMaterial } from '../podiumArcFins'
import { podiumArcadeColumnMaterial } from '../podiumArcade'
import { compileWithScene } from '../stage/shellClipCompile'
import {
  ARCADE_COLUMN_DETAIL_KEY,
  ARC_FIN_DETAIL_KEY,
  CURTAIN_DETAIL_KEY,
  arcFinDetailCompile,
  arcadeColumnDetailCompile,
  curtainDetailCompile,
  type DetailCompile,
} from './shader'

/**
 * 幕墙室内视差、卷帘、夜间亮窗，以及裙房铝翅和柱廊的高度接触阴影。
 * DemandLoop 在首帧 2600ms 之后才 import 本文件，这些着色器文本不进 hardGate。
 *
 * 换着色器要重新编译。直接改场景里的材质，下一帧会同步编译，镜头会顿一下。
 * 所以先用克隆材质在屏外把程序编好（收拢和进层裁切两种变体），
 * 再把 onBeforeCompile 和缓存键写回原材质。缓存键相同，原材质直接拿到编好的程序。
 */

interface Patch {
  material: Material
  compile: DetailCompile
  key: string
  /** 场景里是实例网格。实例和非实例是两套程序。 */
  instanced: boolean
}

type Compile = Material['onBeforeCompile']

const litRooms = { value: 0 }
// 克隆材质一直留着，编好的程序才不会在原材质接手之前被回收。
const retained: Material[] = []
let task: Promise<boolean> | null = null

function syncLitRooms(): boolean {
  const state = useTwinStore.getState()
  const next = state.presentation === 'lit' && state.dayNight === 'night' ? 1 : 0
  if (litRooms.value === next) return false
  litRooms.value = next
  return true
}

function patches(): Patch[] {
  const curtain = curtainDetailCompile(curtainMaterial.onBeforeCompile as unknown as DetailCompile, litRooms)
  return [
    { material: curtainMaterial, compile: curtain, key: CURTAIN_DETAIL_KEY, instanced: false },
    { material: eastFacadeGlassMaterial, compile: curtain, key: CURTAIN_DETAIL_KEY, instanced: false },
    { material: podiumArcFinMaterial, compile: arcFinDetailCompile, key: ARC_FIN_DETAIL_KEY, instanced: true },
    { material: podiumArcadeColumnMaterial, compile: arcadeColumnDetailCompile, key: ARCADE_COLUMN_DETAIL_KEY, instanced: true },
  ]
}

function dress(material: Material, patch: Patch): void {
  material.onBeforeCompile = patch.compile as unknown as Compile
  material.customProgramCacheKey = () => patch.key
  material.needsUpdate = true
}

async function prewarm(gl: WebGLRenderer, scene: Scene, camera: Camera, list: Patch[]): Promise<void> {
  const geometry = new BoxGeometry(1, 1, 1)
  const cut = [new Plane(new Vector3(0, -1, 0), 1)]
  const host = new Group()
  host.name = 'FacadeDetailPrewarm'
  for (const patch of list) {
    // 收拢时没有裁切平面，进层时 FloorCut 给外壳挂 1 个。两种都先编好。
    for (const clipped of [false, true]) {
      const clone = patch.material.clone()
      dress(clone, patch)
      clone.clippingPlanes = clipped ? cut : null
      clone.clipShadows = clipped
      retained.push(clone)
      const mesh = patch.instanced ? new InstancedMesh(geometry, clone, 1) : new Mesh(geometry, clone)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      host.add(mesh)
    }
  }
  const clippingWas = gl.localClippingEnabled
  gl.localClippingEnabled = true
  let pending: Promise<unknown>
  try {
    // 只走编译，不进场景树，也不出画面。灯光、阴影、雾和环境取自主场景。
    pending = compileWithScene(gl, host, camera, scene)
  } finally {
    gl.localClippingEnabled = clippingWas
  }
  await pending
}

/**
 * 接上近景细节。重复调用拿到同一个结果。
 * 返回 false：编译途中画布没了，或预编译抛错，材质保持首屏那一版。
 */
export function applyFacadeDetail(ctx: {
  gl: WebGLRenderer
  scene: Scene
  camera: Camera
  invalidate: () => void
}): Promise<boolean> {
  task ??= (async () => {
    const list = patches()
    syncLitRooms()
    try {
      await prewarm(ctx.gl, ctx.scene, ctx.camera, list)
    } catch {
      return false
    }
    if (window.__twinRenderer !== ctx.gl) return false
    for (const patch of list) dress(patch.material, patch)
    useTwinStore.subscribe((state, prev) => {
      if (state.presentation === prev.presentation && state.dayNight === prev.dayNight) return
      if (syncLitRooms()) ctx.invalidate()
    })
    window.__twinFacadeDetail = { on: true, at: performance.now(), materials: list.length }
    ctx.invalidate()
    return true
  })()
  return task
}
