import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { useTwinStore } from '../../store/store'
import {
  deskIdFromWorkstationHit,
  takeWorkstationClick,
  workstationClickGesture,
  workstationHitNames,
  type WorkstationClick,
} from './workstationPick'

function chain(names: string[]): WorkstationClick['object'] {
  let parent: WorkstationClick['object'] | null = null
  for (const name of [...names].reverse()) {
    parent = { name, parent }
  }
  return parent!
}

function click(over: Partial<WorkstationClick> = {}): WorkstationClick & { stopped: boolean } {
  const event = {
    object: chain(['WorkstationDesks', 'Workstations', 'FloorInterior']),
    instanceId: 65,
    delta: 0,
    nativeEvent: { shiftKey: false, button: 0 },
    stopped: false,
    stopPropagation() {
      this.stopped = true
    },
    ...over,
  }
  return event
}

describe('点击工位组和搜索走同一条定位', () => {
  const before = useTwinStore.getState()

  afterEach(() => {
    useTwinStore.setState({
      view: before.view,
      selectedFloor: before.selectedFloor,
      focusedDeskId: before.focusedDeskId,
      focusedDeviceId: before.focusedDeviceId,
      focusSeq: before.focusSeq,
    })
  })

  it('桌、椅、显示器都对到同一个工位号', () => {
    expect(deskIdFromWorkstationHit('F12', ['WorkstationDesks'], 65)).toBe('F12-66')
    expect(deskIdFromWorkstationHit('F12', ['WorkstationChairs', 'Workstations'], 0)).toBe('F12-1')
    expect(deskIdFromWorkstationHit('B1', ['WorkstationMonitors'], 2)).toBe('B1-3')
    expect(deskIdFromWorkstationHit('F12', ['FloorSlab', 'FloorPlate'], 65)).toBeNull()
    expect(deskIdFromWorkstationHit('F12', ['WorkstationDesks'], undefined)).toBeNull()
    expect(deskIdFromWorkstationHit('F12', ['WorkstationDesks'], -1)).toBeNull()
    expect(deskIdFromWorkstationHit('F12', ['WorkstationDesks'], 9999)).toBeNull()
  })

  it('名字收到室内根为止', () => {
    const mesh = chain(['', 'WorkstationChairs', 'Workstations', 'FloorInterior', 'Buildings'])
    expect(workstationHitNames(mesh)).toEqual(['WorkstationChairs', 'Workstations', 'FloorInterior'])
  })

  it('拖动、右键、Shift 框选不算点选', () => {
    expect(workstationClickGesture({ delta: 0, shiftKey: false, button: 0 })).toBe(true)
    expect(workstationClickGesture({ delta: 2, shiftKey: false, button: 0 })).toBe(true)
    expect(workstationClickGesture({ delta: 3, shiftKey: false, button: 0 })).toBe(false)
    expect(workstationClickGesture({ delta: 0, shiftKey: true, button: 0 })).toBe(false)
    expect(workstationClickGesture({ delta: 0, shiftKey: false, button: 2 })).toBe(false)
  })

  it('点中工位组就 focusDevice，和搜索一样带上镜头序号', () => {
    const event = click()
    expect(takeWorkstationClick('F12', event)).toBe(true)
    expect(event.stopped).toBe(true)
    const state = useTwinStore.getState()
    expect(state.view).toBe('floor')
    expect(state.selectedFloor).toBe('F12')
    expect(state.focusedDeskId).toBe('F12-66')
    expect(state.focusedDeviceId).toBeNull()
    expect(state.focusSeq).toBe(before.focusSeq + 1)

    const missed = click({ object: chain(['FloorSlab', 'FloorInterior']), instanceId: 4 })
    expect(takeWorkstationClick('F12', missed)).toBe(false)
    expect(missed.stopped).toBe(false)
    expect(useTwinStore.getState().focusSeq).toBe(before.focusSeq + 1)
  })

  it('地上室内和 B1 的点击都接到这一处', () => {
    const interior = readFileSync(new URL('../../floors/JsonFloorInterior.tsx', import.meta.url), 'utf8')
    const basement = readFileSync(new URL('./B1Interior.tsx', import.meta.url), 'utf8')
    expect(interior.match(/takeWorkstationClick\(spec\.id, event\)/g)).toHaveLength(2)
    expect(basement).toMatch(/takeWorkstationClick\('B1', event\)/)
    expect(interior + basement).not.toMatch(/focusDevice\(/)
  })
})
