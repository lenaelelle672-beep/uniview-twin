import { describe, expect, it } from 'vitest'
import { floorDeskCount } from '../floors/deskCounts'
import { clearFloorCache, getFloorPlan } from '../floors/cache'
import { hydrateAllAboveGrade } from '../floors/hydrateForTests'
import { createMockData, DESKS_PER_FLOOR } from '../data/mockData'
import { b1SlabBounds, b1SlabOutline } from '../scene/stage/b1Plan'
import { B1_CORE } from '../scene/stage/layout'
import { STATUS_COLOR, STATUS_HEX, STATUS_SHAPE } from '../scene/stage/status'
import { workstationPosition } from '../scene/stage/workstationPosition'
import { COLUMN_SIZE_M, deskStatusLabel, floorPlanGeometry, planDesks } from './plan'

hydrateAllAboveGrade()

describe('蓝图平面', () => {
  it('F12 画出墙、房间和图纸工位，落点来自 workstationPosition', () => {
    const data = createMockData()
    const plan = floorPlanGeometry('F12')
    const desks = planDesks('F12', data.desks, data.devices)
    expect(plan.rooms.some((room) => room.name.includes('会议') || room.name.includes('茶水'))).toBe(true)
    expect(plan.wallPath?.match(/M/g)?.length).toBeGreaterThan(8)
    expect(plan.columns.length).toBeGreaterThan(8)
    expect(plan.columns).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'C1', w: 0.801, d: 0.901, shape: 'rect' }),
      expect.objectContaining({ shape: 'round', w: 1.195, d: 1.195 }),
    ]))
    expect(plan.columnPath.match(/M/g)).toHaveLength(plan.columns.length)
    expect(plan.columnPath.match(/a/g)).toHaveLength(plan.columns.filter((column) => column.shape === 'round').length * 2)
    expect(desks).toHaveLength(floorDeskCount('F12'))
    const source = data.desks.filter((desk) => desk.floorId === 'F12')
    expect(desks.every((desk) => desk.x === workstationPosition('F12', desk.id).x && desk.z === workstationPosition('F12', desk.id).z)).toBe(true)
    expect(desks.some((desk, index) => desk.x !== source[index].x || desk.z !== source[index].z)).toBe(true)
    expect(new Set(desks.map((desk) => desk.status))).toEqual(new Set(['online', 'idle', 'alarm', 'offline']))
  })

  it('按图纸端点画出首层和七层全部墙线，包括斜墙和第 800 段之后的墙', () => {
    for (const id of ['F1', 'F7']) {
      const plan = getFloorPlan(id)!
      const walls = plan.walls.filter(({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.2)
      expect(walls.length).toBeGreaterThan(4000)
      const geometry = floorPlanGeometry(id)
      expect(geometry.wallPath?.match(/M/g)).toHaveLength(walls.length)
      const diagonal = walls.find(({ a, b }) => Math.abs(a[0] - b[0]) > 0.1 && Math.abs(a[1] - b[1]) > 0.1)!
      for (const wall of [diagonal, walls[walls.length - 1]]) {
        expect(geometry.wallPath).toContain(`M${wall.a}L${wall.b}`)
      }
    }
  })

  it('B1 复用地下室房间、扇形和中庭', () => {
    const plan = floorPlanGeometry('B1')
    expect(plan.rooms.some((room) => room.name === '厨房')).toBe(true)
    expect(plan.rooms.filter((room) => room.name.startsWith('包厢'))).toHaveLength(5)
    expect(plan.fan && plan.fan.length).toBeGreaterThan(4)
    expect(plan.atrium).not.toBeNull()
    expect(plan.walls.length).toBeGreaterThan(4)
    expect(COLUMN_SIZE_M).toBeGreaterThan(0.4)
    expect(plan.columns.every((column) => column.w === COLUMN_SIZE_M && column.d === COLUMN_SIZE_M && column.shape === 'rect')).toBe(true)
    expect(plan.columnPath.match(/M/g)).toHaveLength(plan.columns.length)
  })

  it('B1 楼板、核心筒、柱和工位与三维 B1 同一套坐标', () => {
    const data = createMockData()
    const plan = floorPlanGeometry('B1')
    expect(plan.slab).toEqual(b1SlabOutline())
    expect(plan.outline).toEqual(b1SlabBounds())
    expect(floorPlanGeometry('F12').slab).not.toBeNull()
    expect(floorPlanGeometry('F12').slab!.length).toBeGreaterThan(8)
    const onSlab = (x: number, z: number) =>
      x >= plan.outline.x0 && x <= plan.outline.x1 && z >= plan.outline.z0 && z <= plan.outline.z1
    const desks = planDesks('B1', data.desks, data.devices)
    expect(desks).toHaveLength(DESKS_PER_FLOOR)
    expect(desks.every((desk) => onSlab(desk.x, desk.z))).toBe(true)
    expect(plan.columns.every((column) => onSlab(column.x, column.z))).toBe(true)
    const inCore = plan.walls.filter(
      (wall) => wall.x >= B1_CORE.x0 && wall.x <= B1_CORE.x1 && wall.z >= B1_CORE.z0 && wall.z <= B1_CORE.z1,
    )
    expect(inCore.length).toBeGreaterThan(2)
  })

  it('四种状态的颜色和形状与三维共用一套常量', () => {
    expect(STATUS_SHAPE).toEqual({
      online: 'circle',
      idle: 'square',
      alarm: 'triangle',
      offline: 'cross',
    })
    expect(STATUS_HEX).toEqual({
      online: '#2fbf71',
      idle: '#3d7dff',
      alarm: '#ff4d4f',
      offline: '#a8b0ba',
    })
    for (const status of ['online', 'idle', 'alarm', 'offline'] as const) {
      expect(STATUS_COLOR[status].getHexString()).toBe(STATUS_HEX[status].slice(1))
    }
  })

  it('没有电脑设备的工位是空位，不算进离线', () => {
    const data = createMockData()
    const pc = data.devices.find((device) => device.type === 'pc' && device.floorId === 'F12')
    if (!pc) throw new Error('mock 里应有 F12 的电脑')
    const desks = planDesks('F12', data.desks, [pc])
    const seated = desks.filter((desk) => desk.id === pc.deskId)
    const empty = desks.filter((desk) => desk.id !== pc.deskId)
    expect(seated).toHaveLength(1)
    expect(seated[0]?.status).toBe(pc.status)
    expect(empty.length).toBe(floorDeskCount('F12') - 1)
    expect(empty.every((desk) => desk.status === null)).toBe(true)
    expect(deskStatusLabel(null)).toBe('空位')
    expect(deskStatusLabel('offline')).not.toBe('空位')
  })

  it('图纸尚未加载时 planDesks 不抛「楼层图纸尚未加载」，只跳过落点', () => {
    const data = createMockData()
    const desks = data.desks
      .filter((desk) => desk.floorId === 'F12')
      .slice(0, 3)
      .map((desk, index) => ({ ...desk, floorId: 'F9', id: `F9-${index + 1}`, index: index + 1 }))
    clearFloorCache('F9')
    try {
      expect(() => planDesks('F9', desks, data.devices)).not.toThrow()
      expect(planDesks('F9', desks, data.devices)).toEqual([])
    } finally {
      hydrateAllAboveGrade()
    }
  })

})
