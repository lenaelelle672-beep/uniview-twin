import { resolveWorkstationRef } from '../../locate/ref'
import { useTwinStore } from '../../store/store'

/** 一组工位：桌、椅、显示器。点到哪一件都定位这一组。 */
const WORKSTATION = /^(WorkstationDesks|WorkstationChairs|WorkstationMonitors)$/

export interface WorkstationClick {
  object: { name: string; parent: WorkstationClick['object'] | null }
  instanceId?: number
  delta: number
  nativeEvent: { shiftKey: boolean; button: number }
  stopPropagation: () => void
}

/** 从命中点往父级收集名字，碰到室内根就停。 */
export function workstationHitNames(start: WorkstationClick['object'] | null): string[] {
  const names: string[] = []
  let node = start
  const seen = new Set<WorkstationClick['object']>()
  while (node && !seen.has(node)) {
    seen.add(node)
    if (node.name) names.push(node.name)
    if (node.name === 'FloorInterior') break
    node = node.parent
  }
  return names
}

/**
 * 实例序号和图纸工位号对齐：第 0 个实例是 F12-1。
 * 不是这三件、序号对不上图纸，返回 null。
 */
export function deskIdFromWorkstationHit(
  floorId: string,
  names: readonly string[],
  instanceId: number | undefined,
): string | null {
  if (!names.some((name) => WORKSTATION.test(name))) return null
  if (instanceId == null || !Number.isInteger(instanceId) || instanceId < 0) return null
  return resolveWorkstationRef(`${floorId}-${instanceId + 1}`)?.deskId ?? null
}

/** 拖动、右键、按着 Shift 框选都不算点选。 */
export function workstationClickGesture(input: { delta: number; shiftKey: boolean; button: number }): boolean {
  if (input.shiftKey) return false
  if (input.button !== 0) return false
  return !(input.delta > 2)
}

/**
 * 点中工位组就走和搜索一样的 focusDevice，浮动摘要和镜头都从这里来。
 * 接住了返回 true，调用方要停掉冒泡，免得再点到楼板。
 */
export function takeWorkstationClick(floorId: string, event: WorkstationClick): boolean {
  if (!workstationClickGesture({ delta: event.delta, shiftKey: event.nativeEvent.shiftKey, button: event.nativeEvent.button })) {
    return false
  }
  const deskId = deskIdFromWorkstationHit(floorId, workstationHitNames(event.object), event.instanceId)
  if (!deskId) return false
  event.stopPropagation()
  useTwinStore.getState().focusDevice({ floor: floorId, deskId })
  return true
}
