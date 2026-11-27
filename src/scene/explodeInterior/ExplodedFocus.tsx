import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Box3, Vector3 } from 'three'
import { readExplodeMotion } from '../explode'
import { useTwinStore } from '../../store/store'
import { explodedFloorLift, explodedFocusPose, explodedFogDensity, explodedStackTop, type FocusPose } from './focusPose'

type Rig = NonNullable<Window['__twinRig']>
type RigEvents = {
  addEventListener: (type: string, fn: () => void) => void
  removeEventListener: (type: string, fn: () => void) => void
}
type CameraMotion = typeof import('../stage/cameraMotion')
type Flight = ReturnType<CameraMotion['beginUserCameraFlight']>

/**
 * 写下终点之后的这段时间里，终点被别处改掉就重写。
 * 从单层回总览时 CameraRig 自己有一趟滑行，它的终点在异步拿到续帧模块之后才写进控制器。
 */
const GUARD_MS = 1200
const SAME_POSE_SQ = 1e-4

// CameraRig 总览的注视点上界是 240 m。炸开后 F19 以上的楼层在它上面，用户平移时会被拽回去。
const FOCUS_BOUNDARY = new Box3(new Vector3(-500, 0, -500), new Vector3(500, explodedStackTop() + 8, 500))

const endTarget = new Vector3()
const endEye = new Vector3()
const sentTarget = new Vector3()
const sentEye = new Vector3()
// 上一帧画出来的眼点和注视点。CameraRig 瞬时落位之后、下一帧之前，它还是画面上的位置。
const shownEye = new Vector3()
const shownTarget = new Vector3()
let shown = false
// 总览里上一帧的炸开进度。进层那一拍楼层已经落回原位，要靠它知道刚才抬了多高。
let shownSpread = 0

// 续帧和停稳标记跟 CameraRig 用同一个异步包。本文件加载时就取，点击时已经在缓存里。
let motion: CameraMotion | null = null
void import('../stage/cameraMotion').then((mod) => {
  motion = mod
})

// 这一趟滑行。同一时刻只有一趟。held 要等出了帧才有。
let glide: { done: Promise<void>; held: Flight | null } | null = null

function dropGlide() {
  glide?.held?.cancel()
  glide = null
}

function aim(rig: Rig, pose: FocusPose, smooth: boolean, invalidate: () => void) {
  dropGlide()
  const done = rig.setLookAt(...pose.eye, ...pose.target, smooth)
  if (smooth) glide = { done, held: null }
  // 记下控制器收下的终点，之后拿它判断有没有被别处改写。
  rig.getTarget(sentTarget)
  rig.getPosition(sentEye)
  invalidate()
}

/** 从画面上的位置滑到 pose。控制器已经被瞬时摆走时，先摆回画面上的位置。 */
function glideFromShown(rig: Rig, pose: FocusPose, invalidate: () => void) {
  if (shown) void rig.setLookAt(shownEye.x, shownEye.y, shownEye.z, shownTarget.x, shownTarget.y, shownTarget.z, false)
  aim(rig, pose, shown, invalidate)
}

interface Seen {
  view: string
  spread: boolean
  floorId: string | null
}

/**
 * 总览炸开和收拢时的取景，以及炸开期间的雾。
 *
 * CameraRig 在炸开、收拢的那一拍把镜头瞬时摆到整摞取景或总览机位，画面是跳切。
 * 这里在同一拍、出帧之前把镜头摆回画面上的位置，再滑过去：
 * 选了楼层就滑到那层跟前，没选就滑到 CameraRig 定的位置。
 * 炸开着换层也滑到新的一层。用户拖过、滚过之后不再动镜头，直到下一次换层或炸开。
 */
export function ExplodedFocus() {
  const invalidate = useThree((state) => state.invalidate)
  const scene = useThree((state) => state.scene)
  const width = useThree((state) => state.size.width)
  const height = useThree((state) => state.size.height)
  const view = useTwinStore((state) => state.view)
  const spread = useTwinStore((state) => state.view === 'building' && state.exploded && !state.cam)
  const floorId = useTwinStore((state) => state.selectedFloor)
  const seen = useRef<Seen | null>(null)
  const want = useRef<FocusPose | null>(null)
  const guardUntil = useRef(0)
  const userTook = useRef(false)
  const fogBase = useRef(new WeakMap<object, number>())

  useEffect(() => {
    const before = seen.current
    seen.current = { view, spread, floorId }
    const rig = window.__twinRig
    if (rig && !shown) {
      // 挂上之后可能一直没出帧。demand 下不出帧镜头就没动过，控制器当前值就是画面上的位置。
      rig.getPosition(shownEye, false)
      rig.getTarget(shownTarget, false)
      shown = true
    }
    const spreadChanged = before != null && before.spread !== spread
    const floorChanged = before != null && before.floorId !== floorId
    const moved = spreadChanged || (spread && floorChanged)
    if (moved) userTook.current = false
    want.current = null

    const state = useTwinStore.getState()
    // 进层、切固定机位、还原视点：镜头归别人管。
    if (!rig || state.view !== 'building' || state.cam || window.__vpH || window.__vpT) {
      dropGlide()
      // 从炸开的总览进层：整摞当拍收回原位，镜头还看着这一层炸开后的高处，那里已经空了。
      // 镜头跟着这一层降下来，它在画面上不动；之后单层取景从这里滑到楼板跟前。
      const lift = floorId ? explodedFloorLift(floorId, shownSpread) : 0
      if (rig && shown && before?.spread && state.view === 'floor' && lift > 0 && !window.__vpH && !window.__vpT) {
        void rig.setLookAt(shownEye.x, shownEye.y - lift, shownEye.z, shownTarget.x, shownTarget.y - lift, shownTarget.z, false)
        invalidate()
      }
      shownSpread = 0
      return
    }
    const focus = spread && floorId ? explodedFocusPose(floorId, width / Math.max(1, height)) : null

    if (!moved) {
      // 刚挂上，或者只是画布变了：CameraRig 已经瞬时落位，选了层就直接摆到那层。
      if (focus && !userTook.current) {
        rig.setBoundary(FOCUS_BOUNDARY)
        aim(rig, focus, false, invalidate)
      }
      return
    }

    let pose = focus
    if (!pose) {
      // 炸开着取消选层：没有新的取景，镜头留在原地。
      // 从单层回来：CameraRig 自己滑回去。
      if (!spreadChanged || before?.view === 'floor') return
      // 没选层的炸开，或者收拢：滑到 CameraRig 刚定下的位置。
      rig.getPosition(endEye)
      rig.getTarget(endTarget)
      pose = { eye: [endEye.x, endEye.y, endEye.z], target: [endTarget.x, endTarget.y, endTarget.z] }
    } else {
      rig.setBoundary(FOCUS_BOUNDARY)
    }
    want.current = pose
    guardUntil.current = performance.now() + GUARD_MS
    glideFromShown(rig, pose, invalidate)
  }, [floorId, height, invalidate, spread, view, width])

  useEffect(() => {
    const rig = window.__twinRig as unknown as RigEvents | undefined
    if (!spread || !rig) return undefined
    const release = () => {
      userTook.current = true
      want.current = null
    }
    rig.addEventListener('controlstart', release)
    rig.addEventListener('control', release)
    return () => {
      rig.removeEventListener('controlstart', release)
      rig.removeEventListener('control', release)
    }
  }, [spread])

  useEffect(
    () => () => {
      dropGlide()
      const fog = scene.fog as { density?: number } | null
      const base = fog ? fogBase.current.get(fog) : undefined
      if (fog && base != null) fog.density = base
    },
    [scene],
  )

  // 在控制器 update（优先级 -1）之前：终点被改写就摆回画面上的位置重新滑，这一帧不会画到别处。
  useFrame(() => {
    const pose = want.current
    if (!pose) return
    const rig = window.__twinRig
    if (!rig || window.__vpH || window.__vpT || performance.now() > guardUntil.current) {
      want.current = null
      return
    }
    rig.getTarget(endTarget)
    rig.getPosition(endEye)
    if (endTarget.distanceToSquared(sentTarget) > SAME_POSE_SQ || endEye.distanceToSquared(sentEye) > SAME_POSE_SQ) {
      glideFromShown(rig, pose, invalidate)
    }
  }, -3)

  // 在控制器 update 之后：这一帧要画的位置已经定了。
  useFrame(() => {
    const fog = scene.fog as { density?: number } | null
    if (fog && typeof fog.density === 'number') {
      let base = fogBase.current.get(fog)
      if (base == null) {
        base = fog.density
        fogBase.current.set(fog, base)
      }
      const building = useTwinStore.getState().view === 'building'
      const progress = building ? (window.__twinExplode?.progress ?? readExplodeMotion().progress) : 0
      if (building) shownSpread = progress
      fog.density = explodedFogDensity(base, progress)
    }

    const rig = window.__twinRig
    if (!rig) return
    rig.getPosition(shownEye, false)
    rig.getTarget(shownTarget, false)
    shown = true

    const mine = glide
    if (!mine || mine.held || !motion) return
    // 出了帧才开始占续帧。炸开那一拍主线程要忙几百毫秒，
    // 从写终点就开始算的话，cameraRest 的 1.5 秒超时会把滑行掐掉一截。
    const held = motion.beginUserCameraFlight({ rig: rig as never, invalidate, reason: 'explode-focus' })
    mine.held = held
    void mine.done.then(() => {
      if (glide !== mine) return
      glide = null
      held.settled()
    })
  })

  return null
}
