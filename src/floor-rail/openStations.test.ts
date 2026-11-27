import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTwinStore } from '../store/store'
import {
  STATION_OPEN_CAMERA_WAIT_MS,
  STATION_OPEN_HOLD_TICKS,
  STATION_OPEN_POLL_MS,
  STATION_OPEN_WAIT_MS,
  openStationExplode,
  stationOpenStep,
} from './openStations'

const idle = { storeView: 'building', liveView: 'building', follow: false, aim: 0, entered: false, held: 0, arrived: true }

describe('楼层栏进层后自动炸开工位', () => {
  it('没进单层先等；store 和 __twinView 都到单层才写', () => {
    expect(stationOpenStep(idle)).toBe('wait')
    // view transition 还没回调：store 已经是单层，画面那边还是总览。
    expect(stationOpenStep({ ...idle, storeView: 'floor' })).toBe('wait')
    expect(stationOpenStep({ ...idle, liveView: 'floor' })).toBe('wait')
    expect(stationOpenStep({ ...idle, storeView: 'floor', liveView: 'floor' })).toBe('write')
  })

  it('闩在但目标是 0 也要写；闩稳住几拍才收手', () => {
    const floor = { ...idle, storeView: 'floor', liveView: 'floor', entered: true }
    expect(stationOpenStep({ ...floor, follow: true, aim: 0 })).toBe('write')
    expect(stationOpenStep({ ...floor, follow: false, aim: 1 })).toBe('write')
    expect(stationOpenStep({ ...floor, follow: true, aim: 1, held: 0 })).toBe('hold')
    expect(stationOpenStep({ ...floor, follow: true, aim: 1, held: STATION_OPEN_HOLD_TICKS - 1 })).toBe('done')
  })

  it('镜头还没对到这一层先不炸；闩已经在（换层）就不用等', () => {
    const floor = { ...idle, storeView: 'floor', liveView: 'floor', entered: true, arrived: false }
    expect(stationOpenStep(floor)).toBe('aim')
    expect(stationOpenStep({ ...floor, follow: true, aim: 0 })).toBe('aim')
    expect(stationOpenStep({ ...floor, arrived: true })).toBe('write')
    expect(stationOpenStep({ ...floor, follow: true, aim: 1 })).toBe('hold')
  })

  it('进过单层又回总览就停，不追着炸', () => {
    expect(stationOpenStep({ ...idle, entered: true })).toBe('left')
    expect(stationOpenStep({ ...idle, storeView: 'floor', liveView: 'building', entered: true })).toBe('left')
  })

  describe('轮询', () => {
    const before = useTwinStore.getState().view

    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
      useTwinStore.setState({ view: before })
    })

    it('工位分包在点击那一拍把闩清掉之后，下一拍重新写上', () => {
      const writes: number[] = []
      const host: Parameters<typeof openStationExplode>[0] = {
        __twinView: 'building',
        __twinSetExplodeProgress: (value) => writes.push(value),
      }
      useTwinStore.setState({ view: 'building' })
      openStationExplode(host)
      expect(writes).toEqual([])
      expect(host.__twinExplodeFollow).toBeUndefined()

      // 进层落地，镜头还在路上：不写。
      useTwinStore.setState({ view: 'floor' })
      host.__twinView = 'floor'
      vi.advanceTimersByTime(STATION_OPEN_POLL_MS * 3)
      expect(writes).toEqual([])
      expect(host.__twinExplodeFollow).toBeUndefined()

      // 楼板取景飞到位。
      host.__twinFlyPromiseAt = performance.now()
      vi.advanceTimersByTime(STATION_OPEN_POLL_MS)
      expect(writes).toEqual([1])
      expect(host.__twinExplodeFollow).toBe(true)
      expect(host.__ea).toBe(1)
      expect(host.__es).toBe(false)

      // 模拟工位分包的离层复查把闩清掉。
      host.__twinExplodeFollow = false
      vi.advanceTimersByTime(STATION_OPEN_POLL_MS)
      expect(writes).toEqual([1, 1])
      expect(host.__twinExplodeFollow).toBe(true)

      // 稳住之后不再写。
      vi.advanceTimersByTime(STATION_OPEN_WAIT_MS)
      expect(writes).toEqual([1, 1])
    })

    it('上一次进层留下的到位时刻不算；镜头一直没到，等够了也炸', () => {
      const writes: number[] = []
      const host: Parameters<typeof openStationExplode>[0] = {
        __twinView: 'floor',
        __twinFlyPromiseAt: performance.now() - 1,
        __twinSetExplodeProgress: (value) => writes.push(value),
      }
      useTwinStore.setState({ view: 'floor' })
      openStationExplode(host)
      vi.advanceTimersByTime(STATION_OPEN_CAMERA_WAIT_MS - STATION_OPEN_POLL_MS)
      expect(writes).toEqual([])
      vi.advanceTimersByTime(STATION_OPEN_POLL_MS * 2)
      expect(writes).toEqual([1])
    })

    it('一直没进单层，到时限就停', () => {
      const writes: number[] = []
      const host = { __twinView: 'building', __twinSetExplodeProgress: (value: number) => writes.push(value) }
      useTwinStore.setState({ view: 'building' })
      openStationExplode(host)
      vi.advanceTimersByTime(STATION_OPEN_WAIT_MS + STATION_OPEN_POLL_MS * 2)
      expect(vi.getTimerCount()).toBe(0)
      useTwinStore.setState({ view: 'floor' })
      host.__twinView = 'floor'
      vi.advanceTimersByTime(STATION_OPEN_WAIT_MS)
      expect(writes).toEqual([])
    })

    it('连点两层，前一轮让位，只有后一轮在写', () => {
      const first: number[] = []
      const second: number[] = []
      const hostA: Parameters<typeof openStationExplode>[0] = {
        __twinView: 'floor',
        __twinSetExplodeProgress: (value: number) => first.push(value),
      }
      const hostB: Parameters<typeof openStationExplode>[0] = {
        __twinView: 'floor',
        __twinSetExplodeProgress: (value: number) => second.push(value),
      }
      useTwinStore.setState({ view: 'building' })
      openStationExplode(hostA)
      openStationExplode(hostB)
      useTwinStore.setState({ view: 'floor' })
      hostA.__twinFlyPromiseAt = performance.now()
      hostB.__twinFlyPromiseAt = performance.now()
      vi.advanceTimersByTime(STATION_OPEN_POLL_MS * 4)
      expect(first).toEqual([])
      expect(second).toEqual([1])
    })
  })

  it('FloorList 点击时才 import，本体不进首屏包', () => {
    const list = readFileSync(new URL('../components/FloorList.tsx', import.meta.url), 'utf8')
    expect(list).toMatch(/import\('\.\.\/floor-rail\/openStations'\)/)
    expect(list).not.toMatch(/from '\.\.\/floor-rail/)
    expect(list).not.toMatch(/__twinExplodeFollow|__twinSetExplodeProgress|setTimeout/)
    const source = readFileSync(new URL('./openStations.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/from 'three'|@react-three|requestAnimationFrame/)
  })
})
