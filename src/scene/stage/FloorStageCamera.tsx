import { type CameraControls as CameraControlsImpl } from '@react-three/drei/core/CameraControls'
import { addTail, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Box3, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { resolveWorkstationRef } from '../../locate/ref'
import { useTwinStore } from '../../store/store'
import { activeFloorId } from './cut'
import { obliqueOverviewSeed } from './poses'
import { workstationPosition } from './workstationPosition'
import { retainFrameChannel } from '../frameSchedule'
import { beginCameraMove, markCameraRested, watchCameraRest } from './cameraRest'
import { USER_CAMERA_SMOOTH_TIME, floorFramingGlide } from './cameraTransition'
import { nextStationExplodeFit, stationExplodeFitTailDue, type ExplodeFitMark } from './explodeFitGate'
import {
  STATION_FIT_PADDING,
  explodeFramingHeld,
  frameExplodedStationBox,
  refreshStationExplodeBounds,
  stationBlocksPlateFit,
} from './stationExplodeFit'

type VisibleFocusApi = typeof import('./visibleFocus')
let visibleFocusApi: VisibleFocusApi | null = null

function loadVisibleFocus() {
  if (visibleFocusApi) return
  void import('./visibleFocus').then((mod) => {
    visibleFocusApi = mod
  })
}

type FocusRig = CameraControlsImpl & {
  setFocalOffset?: (x: number, y: number, z: number, enableTransition?: boolean) => Promise<void>
}

const FLOOR_FOV = 44
const DESK_FOV = 38
const POLAR_DIP = 0.78

const corner = new Vector3()

function setFov(camera: PerspectiveCamera, fov: number) {
  if (!camera.isPerspectiveCamera || Math.abs(camera.fov - fov) <= 0.05) return
  camera.fov = fov
  camera.updateProjectionMatrix()
}

function projectBox(camera: PerspectiveCamera, box: Box3) {
  const xs = [box.min.x, box.max.x]
  const ys = [box.min.y, box.max.y]
  const zs = [box.min.z, box.max.z]
  camera.updateMatrixWorld()
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        corner.set(x, y, z).project(camera)
        minX = Math.min(minX, corner.x)
        maxX = Math.max(maxX, corner.x)
        minY = Math.min(minY, corner.y)
        maxY = Math.max(maxY, corner.y)
      }
    }
  }
  return {
    widthRatio: (maxX - minX) / 2,
    heightRatio: (maxY - minY) / 2,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    minY,
    maxY,
  }
}

function applyVisibleFocalOffset(
  rig: FocusRig,
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
  enableTransition: boolean,
  targetWorld?: Vector3,
) {
  loadVisibleFocus()
  if (!visibleFocusApi) {
    void import('./visibleFocus').then((mod) => {
      visibleFocusApi = mod
      mod.applyVisibleFocalOffset(rig, camera, canvas, enableTransition, targetWorld)
    })
    return
  }
  visibleFocusApi.applyVisibleFocalOffset(rig, camera, canvas, enableTransition, targetWorld)
}

function resetFocalOffset(rig: FocusRig | null) {
  if (visibleFocusApi) {
    visibleFocusApi.resetFocalOffset(rig)
    return
  }
  if (!rig || typeof rig.setFocalOffset !== 'function') return
  void rig.setFocalOffset(0, 0, 0, false)
}

async function frameSlab(
  rig: FocusRig,
  camera: PerspectiveCamera,
  plate: Object3D,
  floorId: string,
  canvas: HTMLCanvasElement,
  glide: boolean,
  invalidate: () => void,
  isCancelled: () => boolean,
) {
  plate.updateWorldMatrix(true, true)
  const box = new Box3().setFromObject(plate)
  if (box.isEmpty()) return false
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())
  const seed = obliqueOverviewSeed(center, { x: size.x, z: size.z })
  const start = new Vector3()
  const startTarget = new Vector3()
  if (glide) {
    rig.getPosition(start, false)
    rig.getTarget(startTarget, false)
  }
  beginCameraMove('frame-slab')
  rig.smoothTime = USER_CAMERA_SMOOTH_TIME
  rig.maxPolarAngle = Math.PI / 2 - POLAR_DIP
  setFov(camera, FLOOR_FOV)
  await rig.setLookAt(
    seed.position[0],
    seed.position[1],
    seed.position[2],
    seed.target[0],
    seed.target[1],
    seed.target[2],
    false,
  )
  if (isCancelled()) return false
  window.__twinCameraFramed = floorId
  await rig.fitToBox(box, false)
  if (isCancelled()) return false
  applyVisibleFocalOffset(rig, camera, canvas, false)
  rig.update(0)
  const fitted = projectBox(camera, box)
  if (fitted.widthRatio > 0.05 && fitted.widthRatio < 0.7) {
    await rig.dollyTo(rig.distance * (fitted.widthRatio / 0.78), false)
    if (isCancelled()) return false
    applyVisibleFocalOffset(rig, camera, canvas, false)
    rig.update(0)
  }
  rig.maxPolarAngle = Math.PI
  const settled = projectBox(camera, box)
  window.__twinSlab = { floorId, ...settled }
  if (!glide) {
    window.__twinFlyPromiseAt = performance.now()
    markCameraRested('setLookAt')
    return true
  }
  const end = new Vector3()
  const endTarget = new Vector3()
  rig.getPosition(end, false)
  rig.getTarget(endTarget, false)
  const focal = window.__twinVisibleFocus?.focal
  if (typeof rig.setFocalOffset === 'function') {
    void rig.setFocalOffset(0, 0, 0, false)
    rig.update(0)
  }
  await rig.setLookAt(start.x, start.y, start.z, startTarget.x, startTarget.y, startTarget.z, false)
  if (isCancelled()) return false
  rig.smoothTime = USER_CAMERA_SMOOTH_TIME
  watchCameraRest(rig, invalidate)
  const releaseMotion = retainFrameChannel('motion')
  try {
    const fly = rig.setLookAt(end.x, end.y, end.z, endTarget.x, endTarget.y, endTarget.z, true)
    if (focal && typeof rig.setFocalOffset === 'function') {
      void rig.setFocalOffset(focal.x, focal.y, focal.z, true)
    }
    await fly
    if (isCancelled()) return false
    window.__twinFlyPromiseAt = performance.now()
    markCameraRested('setLookAt')
    return true
  } finally {
    releaseMotion()
  }
}

function flyToDesk(
  rig: FocusRig,
  camera: PerspectiveCamera,
  interior: Object3D,
  floorId: string,
  deskId: string,
  transition: boolean,
  canvas: HTMLCanvasElement,
) {
  interior.updateWorldMatrix(true, false)
  let local: { x: number; z: number }
  try {
    local = workstationPosition(floorId, deskId)
  } catch {
    return false
  }
  const target = new Vector3(local.x, 0.62, local.z)
  interior.localToWorld(target)
  const eye = target.clone().add(new Vector3(2.35, 3.05, 4.35))
  rig.maxPolarAngle = Math.PI
  setFov(camera, DESK_FOV)
  const started = performance.now()
  delete window.__twinLocate
  window.__twinFlyEnd = { deskId, x: eye.x, y: eye.y, z: eye.z, started }
  // 首帧画出来之前做阻尼，SwiftShader 上要等很久才进入 1.2 m。
  // 直达链接在第一帧提交时直接落到工位；已经在看画面时再平滑飞入。
  beginCameraMove('fly-desk')
  rig.smoothTime = USER_CAMERA_SMOOTH_TIME
  if (!transition) {
    void rig.setLookAt(eye.x, eye.y, eye.z, target.x, target.y, target.z, false).then(() => {
      window.__twinFlyPromiseAt = performance.now()
      markCameraRested('setLookAt')
    })
    applyVisibleFocalOffset(rig, camera, canvas, false, target)
    rig.update(0)
    applyVisibleFocalOffset(rig, camera, canvas, false, target)
    markLocated(deskId, started)
    return true
  }
  const releaseMotion = retainFrameChannel('motion')
  void rig.setLookAt(eye.x, eye.y, eye.z, target.x, target.y, target.z, true).then(() => {
    releaseMotion()
    window.__twinFlyPromiseAt = performance.now()
    applyVisibleFocalOffset(rig, camera, canvas, false, target)
    markLocated(deskId, started)
    markCameraRested('setLookAt')
  })
  applyVisibleFocalOffset(rig, camera, canvas, true, target)
  return true
}

function markLocated(deskId: string, started: number) {
  if (window.__twinLocate?.deskId === deskId) return
  window.__twinLocate = {
    ms: Math.round(performance.now()),
    flyMs: Math.round(performance.now() - started),
    deskId,
  }
  window.dispatchEvent(new CustomEvent('twin-locate-rest'))
}

export function FloorStageCamera() {
  const active = useTwinStore((state) => activeFloorId(state.view, state.selectedFloor))
  const focusedDeskId = useTwinStore((state) => state.focusedDeskId)
  const invalidate = useThree((state) => state.invalidate)
  const focusSeq = useTwinStore((state) => state.focusSeq)
  const controls = useThree((state) => state.controls)
  const camera = useThree((state) => state.camera)
  const scene = useThree((state) => state.scene)
  const size = useThree((state) => state.size)
  const gl = useThree((state) => state.gl)
  const focused = focusedDeskId ? resolveWorkstationRef(focusedDeskId) : null
  const deskId = focused && focused.floorId === active ? focused.deskId : null
  const targetKey = active ? `${active}:${deskId ?? 'slab'}:${focusSeq}` : ''
  const key = targetKey ? `${targetKey}:${size.width}x${size.height}` : ''
  const presented = useRef(false)
  const framedKey = useRef('')
  const manualTarget = useRef('')
  const framing = useRef({ active: '', focusSeq: -1, width: 0, height: 0 })
  const flightToken = useRef(0)
  const flightHandoff = useRef(false)
  const explodeMark = useRef<ExplodeFitMark | null>(null)
  const explodeBusy = useRef(false)
  const explodeAlive = useRef(true)
  const considerExplodeFit = useRef<() => void>(() => {})
  const plateFlight = useRef(0)

  useEffect(() => {
    const rig = controls as (FocusRig & {
      addEventListener?: (type: string, fn: () => void) => void
      removeEventListener?: (type: string, fn: () => void) => void
    }) | null
    if (!rig?.addEventListener || !rig.removeEventListener) return undefined
    const onStart = () => beginCameraMove('controlstart')
    const onControl = () => {
      if (key && framedKey.current === key && !window.__twinFloorPlan?.held && !explodeFramingHeld()) {
        manualTarget.current = targetKey
      }
    }
    const onEnd = () => watchCameraRest(rig, invalidate)
    rig.addEventListener('controlstart', onStart)
    rig.addEventListener('control', onControl)
    rig.addEventListener('controlend', onEnd)
    return () => {
      rig.removeEventListener('controlstart', onStart)
      rig.removeEventListener('control', onControl)
      rig.removeEventListener('controlend', onEnd)
    }
  }, [controls, invalidate, key, targetKey])

  useFrame(() => {
    presented.current = true
    // T118：平面图占着默认相机时，这里不改透视机位，也不用正交相机的位置判断飞到没到。
    if (window.__twinFloorPlan?.held === true) return
    const end = window.__twinFlyEnd
    if (end && window.__twinLocate?.deskId !== end.deskId) {
      const perspective = camera as PerspectiveCamera
      const dx = perspective.position.x - end.x
      const dy = perspective.position.y - end.y
      const dz = perspective.position.z - end.z
      if (dx * dx + dy * dy + dz * dz < 1.2 * 1.2) markLocated(end.deskId, end.started)
    }

    const rig = controls as FocusRig | null
    if (!rig || !active) return
    if (manualTarget.current === targetKey || explodeFramingHeld()) {
      framedKey.current = key
      return
    }
    if (framedKey.current === key) return
    if (deskId) {
      const interior = scene.getObjectByName('FloorInterior')
      if (!interior) return
      interior.updateMatrixWorld(true)
      flyToDesk(rig, camera as PerspectiveCamera, interior, active, deskId, false, gl.domElement)
      framedKey.current = key
      watchCameraRest(rig, invalidate)
      return
    }
    if (stationBlocksPlateFit()) {
      framedKey.current = key
      return
    }
    const plate = scene.getObjectByName('FloorPlate')
    if (!plate) return
    framedKey.current = key
    const committed = framing.current
    const sameFloor = committed.active === active && committed.focusSeq === focusSeq
    const glide = floorFramingGlide({
      seen: true,
      targetChanged: !sameFloor,
      resizeOnly: false,
    })
    const plateTicket = ++plateFlight.current
    void frameSlab(
      rig,
      camera as PerspectiveCamera,
      plate,
      active,
      gl.domElement,
      glide,
      invalidate,
      () => plateFlight.current !== plateTicket || stationBlocksPlateFit(),
    ).then((ok) => {
      if (plateFlight.current !== plateTicket || !ok) return
      watchCameraRest(rig, invalidate)
    })
  })

  useLayoutEffect(() => {
    // T118：正交俯视挂着时把这次取景交回去，framedKey 保持原样，退出后透视还在进平面图之前的那一镜。
    if (window.__twinFloorPlan?.held === true) {
      flightHandoff.current = true
      return () => {
        flightHandoff.current = false
      }
    }
    const rig = controls as FocusRig | null
    let stopRetry = false
    let attempts = 0
    // 冷启动直达仍瞬时。场景已经出过帧再选层 / 换层 / 点工位，才滑过去。
    // 纯缩放不滑。提交记在微任务里，StrictMode 重放这一次时仍能看出目标变了。
    const nextFrame = { active: active ?? '', focusSeq, width: size.width, height: size.height }
    const committed = framing.current
    const sameFloor = committed.active === nextFrame.active && committed.focusSeq === nextFrame.focusSeq
    const resizeOnly = sameFloor && (committed.width !== size.width || committed.height !== size.height)
    const seen = presented.current || window.__twinFirstFrameAt != null
    const glide = floorFramingGlide({ seen, targetChanged: !sameFloor, resizeOnly })
    if (manualTarget.current !== targetKey) manualTarget.current = ''
    if (explodeFramingHeld()) {
      if (key) framedKey.current = key
      return
    }
    // 窗口尺寸只改变投影比例。切层或定位新工位时仍由取景逻辑接管。
    if ((key && manualTarget.current === targetKey) || (!deskId && stationBlocksPlateFit())) {
      if (key) framedKey.current = key
      framing.current = nextFrame
      flightHandoff.current = true
      return () => {
        flightHandoff.current = false
      }
    }
    // 同一取景被 invalidate / controls 重跑时，不要取消已经发出的 setLookAt(true)。
    if (key && framedKey.current === key) {
      flightHandoff.current = true
      return () => {
        flightHandoff.current = false
        const token = flightToken.current
        queueMicrotask(() => {
          if (flightHandoff.current || flightToken.current !== token) return
          if (explodeFramingHeld()) return
          flightToken.current += 1
          framedKey.current = ''
          resetFocalOffset(rig)
        })
      }
    }
    flightHandoff.current = false
    const mine = ++flightToken.current
    queueMicrotask(() => {
      if (flightToken.current === mine) framing.current = nextFrame
    })
    if (active) loadVisibleFocus()
    const stillMine = () => flightToken.current !== mine
    const tick = () => {
      if (stopRetry || stillMine()) return
      const ready = rig && typeof rig.setLookAt === 'function' && typeof rig.fitToBox === 'function'
      if (!ready || !rig) {
        if (attempts < 40) {
          attempts += 1
          requestAnimationFrame(tick)
        }
        return
      }
      if (!active) {
        rig.smoothTime = USER_CAMERA_SMOOTH_TIME
        resetFocalOffset(rig)
        return
      }
      if (framedKey.current === key) return
      if (deskId) {
        const interior = scene.getObjectByName('FloorInterior')
        if (!interior) {
          if (attempts < 90) {
            attempts += 1
            requestAnimationFrame(tick)
          }
          return
        }
        flyToDesk(rig, camera as PerspectiveCamera, interior, active, deskId, glide, gl.domElement)
        framedKey.current = key
        watchCameraRest(rig, invalidate)
        return
      }
      if (stationBlocksPlateFit()) {
        framedKey.current = key
        return
      }
      const plate = scene.getObjectByName('FloorPlate')
      if (!plate) {
        if (attempts < 90) {
          attempts += 1
          requestAnimationFrame(tick)
        }
        return
      }
      framedKey.current = key
      void frameSlab(
        rig,
        camera as PerspectiveCamera,
        plate,
        active,
        gl.domElement,
        glide,
        invalidate,
        stillMine,
      ).then((ok) => {
        if (stillMine() || !ok) return
        watchCameraRest(rig, invalidate)
      })
    }
    tick()
    return () => {
      stopRetry = true
      flightHandoff.current = false
      const token = mine
      queueMicrotask(() => {
        if (flightHandoff.current || flightToken.current !== token) return
        if (explodeFramingHeld()) return
        flightToken.current += 1
        framedKey.current = ''
        resetFocalOffset(rig)
      })
    }
  }, [active, camera, controls, deskId, focusSeq, gl, invalidate, key, scene, size.height, size.width, targetKey])

  // 优先级保持 0。正优先级会关掉 R3F 自己的渲染。
  // 工位时钟往往比这次回调更晚写完。1920 昼景停稳后 demand 不再交帧，
  // open fit 不能留到下一帧，否则 afterOpen.fit 一直是 null，距离停在进层。
  const considerStationExplodeFit = () => {
    if (window.__twinFloorPlan?.held === true) return
    const rig = controls as FocusRig | null
    if (!explodeAlive.current || !rig || !active || explodeBusy.current || explodeFramingHeld()) return
    if (deskId) return
    const stats = window.__twinStationExplode
    const decision = nextStationExplodeFit(
      {
        view: 'floor',
        active: stats?.active === true,
        progress: stats?.progress ?? 0,
        animating: stats?.animating === true,
        now: performance.now(),
        held: false,
        floorId: active,
        width: size.width,
        height: size.height,
      },
      explodeMark.current,
    )
    if (!decision.fit || decision.mark == null || decision.kind === '') {
      explodeMark.current = decision.mark
      return
    }
    if (typeof rig.fitToBox !== 'function' || typeof rig.dollyTo !== 'function' || typeof rig.update !== 'function') return
    const perspective = camera as PerspectiveCamera
    const canvas = gl.domElement
    const mark = decision.mark
    const cancelled = () => explodeFramingHeld()
    const takeOverPlateFlight = () => {
      manualTarget.current = ''
      flightToken.current += 1
      plateFlight.current += 1
    }
    if (decision.kind === 'close') {
      const plate = scene.getObjectByName('FloorPlate')
      if (!plate) return
      takeOverPlateFlight()
      explodeBusy.current = true
      beginCameraMove('station-explode')
      void frameSlab(rig, perspective, plate, active, canvas, false, invalidate, cancelled)
        .then((ok) => {
          if (!ok || cancelled()) return
          explodeMark.current = mark
          window.__twinStationExplodeFit = { kind: 'close', progress: 0, dolly: false }
          watchCameraRest(rig, invalidate)
        })
        .finally(() => {
          explodeBusy.current = false
        })
      return
    }
    const box = refreshStationExplodeBounds(scene)
    if (!box) return
    takeOverPlateFlight()
    const kind = decision.kind === 'scrub' ? 'scrub' : 'open'
    explodeBusy.current = true
    beginCameraMove('station-explode')
    void frameExplodedStationBox(rig, box, {
      polarDip: POLAR_DIP,
      padding: STATION_FIT_PADDING,
      smoothTime: USER_CAMERA_SMOOTH_TIME,
      cancelled,
      afterFit: () => {
        applyVisibleFocalOffset(rig, perspective, canvas, false)
      },
      widthRatio: () => projectBox(perspective, box).widthRatio,
    })
      .then((result) => {
        if (!result.ok || cancelled()) return
        explodeMark.current = mark
        window.__twinStationExplodeFit = { kind, progress: mark.progress, dolly: result.dolly }
        markCameraRested('setLookAt')
        watchCameraRest(rig, invalidate)
      })
      .finally(() => {
        explodeBusy.current = false
      })
  }

  considerExplodeFit.current = considerStationExplodeFit

  useEffect(() => {
    explodeAlive.current = true
    // 循环要停时才跑，排在全部 useFrame 之后。不把 frameloop 改成 always。
    const stop = addTail(() => {
      if (!explodeAlive.current) return
      if (!stationExplodeFitTailDue(window.__twinStationExplode, explodeMark.current)) return
      considerExplodeFit.current()
    })
    return () => {
      explodeAlive.current = false
      stop()
    }
  }, [])

  useFrame(() => {
    considerStationExplodeFit()
  })

  return null
}
