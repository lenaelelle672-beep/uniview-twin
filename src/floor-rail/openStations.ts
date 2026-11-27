import { noteFrameInput } from '../scene/idleFrames'
import { useTwinStore } from '../store/store'

/**
 * 左侧楼层栏进层或换层后，自动把工位炸开。
 * FloorList 在点击时才 import 本文件，不进 hardGate / balancedFx。
 *
 * enterFloor 包在 view transition 里，回调晚于这次点击。点击那一拍 `__twinView` 还是总览，
 * 工位分包会把跟随闩清掉。所以等 store 和 `__twinView` 都落到单层再写目标，
 * 写完连续几拍确认闩还在才收手。
 * 用 setTimeout 轮询：后台标签页的 rAF 会停，定时器还在走。
 */
export const STATION_OPEN_WAIT_MS = 5000
export const STATION_OPEN_POLL_MS = 60
/** 闩连续这么多拍没被清掉，才算工位分包接住了。 */
export const STATION_OPEN_HOLD_TICKS = 3
/**
 * 进层后最多等镜头这么久。镜头没到就炸，工位一动楼板取景就让位，
 * 镜头会停在进层前的位置上，等炸完才跳过来，整段拉开的过程都在画面外。
 */
export const STATION_OPEN_CAMERA_WAIT_MS = 2400

interface OpenHost {
  __twinView?: string
  __twinExplodeFollow?: boolean
  __ea?: number
  __es?: boolean
  __twinSetExplodeProgress?: (value: number) => void
  /** 楼板取景飞到位的时刻（performance.now()）。 */
  __twinFlyPromiseAt?: number
}

export type StationOpenStep = 'wait' | 'aim' | 'write' | 'hold' | 'done' | 'left'

/**
 * 一拍里该做什么。
 * wait：还没进单层。aim：进了单层，镜头还在路上，先不炸。
 * write：镜头到了，闩不在或目标是 0，要写。hold：闩在，再看几拍。
 * done：闩稳住了。left：进过单层又离开了，用户已经回总览，不再追着炸。
 */
export function stationOpenStep(input: {
  storeView: string
  liveView: string | undefined
  follow: boolean
  aim: number
  entered: boolean
  held: number
  /** 镜头已经对到这一层，或者等够了。 */
  arrived: boolean
}): StationOpenStep {
  const inFloor = input.storeView === 'floor' && input.liveView === 'floor'
  if (!inFloor) return input.entered ? 'left' : 'wait'
  if (!(input.follow && input.aim > 0)) return input.arrived ? 'write' : 'aim'
  return input.held + 1 >= STATION_OPEN_HOLD_TICKS ? 'done' : 'hold'
}

let ticket = 0

export function openStationExplode(host: OpenHost | undefined = typeof window === 'undefined' ? undefined : window): void {
  if (!host) return
  const mine = ++ticket
  const startedAt = performance.now()
  const deadline = startedAt + STATION_OPEN_WAIT_MS
  let held = 0
  let entered = false
  let enteredAt = 0
  const tick = () => {
    // 又点了别的楼层，旧的这一轮让位。
    if (mine !== ticket) return
    const now = performance.now()
    // 这次点击之后楼板取景飞到位了才算到。一直没到（取景被别的东西占着）就按时限放行。
    const arrived =
      (host.__twinFlyPromiseAt ?? -1) >= startedAt || (entered && now - enteredAt >= STATION_OPEN_CAMERA_WAIT_MS)
    const step = stationOpenStep({
      storeView: useTwinStore.getState().view,
      liveView: host.__twinView,
      follow: host.__twinExplodeFollow === true,
      aim: host.__ea ?? 0,
      entered,
      held,
      arrived,
    })
    if (step === 'done' || step === 'left') return
    if (step !== 'wait' && !entered) {
      entered = true
      enteredAt = now
    }
    if (step === 'hold') held += 1
    if (step === 'write') {
      held = 0
      // 镜头停稳之后才写，离点击已经过了输入窗。这一笔要记成操作，拉开的第一帧才会马上画。
      noteFrameInput(now)
      host.__twinExplodeFollow = true
      host.__es = false
      host.__ea = 1
      const setProgress = host.__twinSetExplodeProgress
      if (setProgress) setProgress(1)
      else useTwinStore.getState().setExploded(true)
    }
    if (performance.now() < deadline) setTimeout(tick, STATION_OPEN_POLL_MS)
  }
  tick()
}
