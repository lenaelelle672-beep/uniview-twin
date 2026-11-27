import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXPLODE_DURATION_S, explodeProgress, resetExplodeMotion, resetStationExplodeMotion, stepExplodeMotion, stepStationExplodeMotion } from './explode'
import {
  STATION_BADGE_LIFT_M,
  STATION_CHAIR_PULLBACK_M,
  STATION_DYNAMIC_DRAW,
  STATION_EXPLODE_GAP_M,
  STATION_FLOOR_MAX_SPREAD_M,
  STATION_MONITOR_LIFT_M,
  STATION_WALL_CUT_SCALE,
  applyMemberProgress,
  applyStationProgress,
  bakeStationPairs,
  levelFrame,
  matrixHandle,
  matrixWithTranslation,
  stationDelta,
  stationTick,
  type InstanceSink,
  type Mat4,
} from './stationExplode'
import { STATION_EXPLODE_SOURCE_BLOCK } from '../../scripts/stationExplodePlugin'
import { createStationDrive, driveStation, type StationNode } from '../station-explode/drive'
import { bindStationView, paceStationClock, resetStationFrameClock, STATION_FRAME_STEP_S } from '../station-explode/mount'
import { explodePickProbe, resetExplodePickForTests } from './pick/explodePick'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

function identityAt(x: number, y: number, z: number, rotY = 0): Mat4 {
  return matrixWithTranslation(x, y, z, rotY)
}

function sinkFrom(matrices: Mat4[]): InstanceSink & {
  needs: number
  array: number[]
  instanceMatrix: { array: number[]; needsUpdate: boolean; usage: number; setUsage: (usage: number) => void }
} {
  const array = new Array<number>(matrices.length * 16).fill(0)
  matrices.forEach((matrix, index) => {
    matrix.elements.forEach((value, element) => {
      array[index * 16 + element] = value
    })
  })
  const bag = {
    needs: 0,
    array,
    count: matrices.length,
    instanceMatrix: {
      array,
      set needsUpdate(value: boolean) {
        if (value) bag.needs += 1
      },
      get needsUpdate() {
        return false
      },
      usage: 0,
      setUsage(usage: number) {
        bag.instanceMatrix.usage = usage
      },
    },
    setMatrixAt(index: number, matrix: { toArray: (target: { [index: number]: number }, offset?: number) => void }) {
      matrix.toArray(array, index * 16)
    },
  }
  return bag
}

function translation(array: number[], index: number): { x: number; z: number } {
  return { x: array[index * 16 + 12], z: array[index * 16 + 14] }
}

describe('工位层', () => {
  it('按带聚层，相邻层全开时正好拉开间距，同层一起动', () => {
    const rests = [identityAt(0, 0, 0), identityAt(2, 0, 0), identityAt(0, 0, 2.2), identityAt(2, 0, 2.2)]
    const baked = bakeStationPairs(rests)
    expect(baked.frame.axis).toBe('z')
    expect(baked.frame.radial).toBe(false)
    const shifts = baked.pairs.map((pair) => pair.explode.elements[14] - pair.rest.elements[14])
    expect(shifts[0]).toBeCloseTo(shifts[1] ?? 0, 5)
    expect(shifts[2]).toBeCloseTo(shifts[3] ?? 0, 5)
    expect((shifts[2] ?? 0) - (shifts[0] ?? 0)).toBeCloseTo(STATION_EXPLODE_GAP_M, 5)
    expect(baked.pairs[0]?.explode.elements[12]).toBe(0)
    expect(baked.pairs[0]?.explode.elements[0]).toBe(rests[0]?.elements[0])
  })

  it('层数相同时走跨度更大的轴', () => {
    const wide = [identityAt(-8, 0, 0), identityAt(8, 0, 0.2)]
    const baked = bakeStationPairs(wide)
    expect(baked.frame.axis).toBe('x')
    const moved = (baked.pairs[1]?.explode.elements[12] ?? 0) - (baked.pairs[0]?.explode.elements[12] ?? 0)
    const rested = (wide[1]?.elements[12] ?? 0) - (wide[0]?.elements[12] ?? 0)
    expect(moved - rested).toBeCloseTo(STATION_EXPLODE_GAP_M, 5)
  })

  it('只有一层时沿质心径向拉开，旋转列不动', () => {
    const rests = [identityAt(0, 0.2, 0, 0.4), identityAt(0.2, 0.2, 0.1, 0.4)]
    const baked = bakeStationPairs(rests)
    expect(baked.frame.radial).toBe(true)
    const delta = stationDelta(baked.frame, 0, 0)
    expect(Math.hypot(delta.x, delta.z)).toBeGreaterThan(0)
    expect(baked.pairs[0]?.explode.elements[0]).toBeCloseTo(rests[0]?.elements[0] ?? 0, 5)
    expect(baked.pairs[0]?.explode.elements[13]).toBeCloseTo(0.2, 5)
  })

  it('徽标用工位的同一套层，进度 0 和 1 精确落在 rest / explode', () => {
    const desks = [identityAt(1, 0, 0), identityAt(1, 0, 2.2)]
    const frame = levelFrame([
      { x: 1, z: 0 },
      { x: 1, z: 2.2 },
    ])
    const badge = bakeStationPairs([identityAt(4, 1.88, 2.2)], frame)
    const desk = bakeStationPairs(desks, frame)
    expect(badge.pairs[0]?.explode.elements[14] - 2.2).toBeCloseTo(
      (desk.pairs[1]?.explode.elements[14] ?? 0) - 2.2,
      5,
    )
    const sink = sinkFrom(desks)
    applyStationProgress(sink, desk.pairs, 0)
    expect(translation(sink.array, 0)).toEqual({ x: 1, z: 0 })
    expect(sink.needs).toBe(1)
    sink.needs = 0
    applyStationProgress(sink, desk.pairs, 1)
    expect(translation(sink.array, 1).z).toBeCloseTo(desk.pairs[1]?.explode.elements[14] ?? 0, 5)
    expect(sink.array[0]).toBeCloseTo(desks[0]?.elements[0] ?? 0, 5)
    expect(sink.needs).toBe(1)
    expect(sink.instanceMatrix.usage).toBe(0)
  })

  it('一个网格一批写完只把 needsUpdate 置一次', () => {
    const rests = [identityAt(0, 0, 0), identityAt(0, 0, 2.2), identityAt(0, 0, 4.4)]
    const baked = bakeStationPairs(rests)
    const sink = sinkFrom(rests)
    const written = applyStationProgress(sink, baked.pairs, 0.4)
    expect(written).toBe(3)
    expect(sink.needs).toBe(1)
    const handle = matrixHandle(baked.pairs[0]?.rest.elements ?? [])
    const copy: number[] = []
    handle.toArray(copy, 0)
    expect(copy[12]).toBe(0)
  })

  it('标签成员只改平移列，矩阵自动更新在写的时候关掉', () => {
    const rests = [identityAt(0, 1, 0), identityAt(0, 1, 2.2)]
    const baked = bakeStationPairs(rests)
    const members = rests.map((rest) => ({
      matrix: { elements: rest.elements.slice() },
      matrixAutoUpdate: true,
      matrixWorldNeedsUpdate: false,
    }))
    members[0]!.matrix.elements[0] = 0.5
    applyMemberProgress(members, baked.pairs, 1)
    expect(members[0]?.matrix.elements[0]).toBe(0.5)
    expect(members[0]?.matrix.elements[14]).toBeCloseTo(baked.pairs[0]?.explode.elements[14] ?? 0, 5)
    expect(members[0]?.matrixAutoUpdate).toBe(false)
    expect(members[1]?.matrixWorldNeedsUpdate).toBe(true)
  })

  it('整层多工位时双排工位岛整体移动不撕裂、水平跨度收在楼板包络内，且椅后退、屏幕与圆标竖直分层', () => {
    resetStationExplodeMotion()
    // 模拟 6 组背靠背双排工位岛（每岛两排相距 0.7m，岛与岛相距 3.6m），共 12 张工位
    const islandXs = [-18, -14.4, -10.8, 0, 10.8, 18]
    const deskRests: Mat4[] = []
    const chairRests: Mat4[] = []
    const monitorRests: Mat4[] = []
    islandXs.forEach((baseX) => {
      // 西向桌（朝 -X，rotY = +π/2）与东向背靠背桌（朝 +X，rotY = -π/2）
      deskRests.push(identityAt(baseX, 0, 0, Math.PI / 2), identityAt(baseX + 0.7, 0, 0, -Math.PI / 2))
      chairRests.push(identityAt(baseX, 0, 0, Math.PI / 2), identityAt(baseX + 0.7, 0, 0, -Math.PI / 2))
      monitorRests.push(identityAt(baseX, 0, 0, Math.PI / 2), identityAt(baseX + 0.7, 0, 0, -Math.PI / 2))
    })

    const desks = sinkFrom(deskRests)
    const chairs = sinkFrom(chairRests)
    const monitors = sinkFrom(monitorRests)
    const walls = sinkFrom([identityAt(0, 0, -5), identityAt(4, 0, 5)])
    const badges = sinkFrom([identityAt(-18, 1.88, 0)])
    const badgeNode = {
      name: 'DeviceBadges',
      ...badges,
      isInstancedMesh: true,
      userData: {
        badgePoseOwned: true,
        badgeFloorId: 'F12',
        badgeRests: [{ x: -18, y: 1.88, z: 0 }],
      },
    }
    const scene: StationNode = {
      getObjectByName(name: string) {
        if (name === 'WorkstationDesks') return { name, ...desks, isInstancedMesh: true }
        if (name === 'WorkstationChairs') return { name, ...chairs, isInstancedMesh: true }
        if (name === 'WorkstationMonitors') return { name, ...monitors, isInstancedMesh: true }
        if (name === 'FloorWalls') return { name, ...walls, isInstancedMesh: true }
        if (name === 'DeviceBadges') return badgeNode
        return undefined
      },
    }

    const drive = createStationDrive()
    driveStation(drive, scene, true, 'floor', 1)
    const done = driveStation(drive, scene, true, 'floor', 1 + EXPLODE_DURATION_S)
    expect(done.progress).toBe(1)
    expect(drive.frame?.tiered).toBe(true)
    expect(drive.frame?.keys).toHaveLength(islandXs.length)

    // 1. 同一双排工位岛的两张桌子平移增量相同（不从中间撕裂）
    const d0 = (desks.array[12] ?? 0) - (-18)
    const d1 = (desks.array[16 + 12] ?? 0) - (-17.3)
    expect(d0).toBeCloseTo(d1, 5)

    // 2. 最外侧工位水平偏移不超过总包络上限的一半（绝不飞出 ±20m 穿墙）
    expect(Math.abs(d0)).toBeLessThanOrEqual(STATION_FLOOR_MAX_SPREAD_M / 2 + 1e-5)

    // 3. 办公椅在岛位移基础上沿各自局部 +Z 朝向后退 STATION_CHAIR_PULLBACK_M
    const c0ShiftX = (chairs.array[12] ?? 0) - (-18)
    const c1ShiftX = (chairs.array[16 + 12] ?? 0) - (-17.3)
    expect(c0ShiftX - d0).toBeCloseTo(STATION_CHAIR_PULLBACK_M, 5)
    expect(c1ShiftX - d1).toBeCloseTo(-STATION_CHAIR_PULLBACK_M, 5)

    // 4. 显示器竖直抬升 STATION_MONITOR_LIFT_M，设备圆标抬升 STATION_BADGE_LIFT_M，内墙平滑降为沙盘腰线墙
    expect(monitors.array[13]).toBeCloseTo(STATION_MONITOR_LIFT_M, 5)
    expect(badges.array[13]).toBeCloseTo(1.88 + STATION_BADGE_LIFT_M, 5)
    expect(walls.array[5]).toBeCloseTo(STATION_WALL_CUT_SCALE, 5)

    // 5. 收拢后精确回到 rest
    const closed = driveStation(drive, scene, false, 'floor', 2)
    expect(closed.progress).toBe(0)
    expect(desks.array[12]).toBeCloseTo(-18, 6)
    expect(chairs.array[12]).toBeCloseTo(-18, 6)
    expect(monitors.array[13]).toBeCloseTo(0, 6)
    expect(badges.array[13]).toBeCloseTo(1.88, 6)
    expect(walls.array[5]).toBeCloseTo(1, 6)
    resetStationExplodeMotion()
  })

  it('异步进层首拍工位未挂出时不锁死 captured，切换楼层工位数变化时自动重捕新楼层', () => {
    resetStationExplodeMotion()
    const drive = createStationDrive()
    const emptyScene: StationNode = { getObjectByName: () => undefined }

    // 第 1 拍：已进入单层并点开爆炸，但图纸异步加载尚未挂出 WorkstationDesks
    const tick1 = driveStation(drive, emptyScene, true, 'floor', 1)
    expect(tick1.active).toBe(true)
    expect(drive.captured).toBe(false)

    // 第 2 拍：F12 的 2 张工位挂出，立即成功捕获并推进位移
    const desksF12 = sinkFrom([identityAt(0, 0, 0), identityAt(0, 0, 2.2)])
    const sceneF12: StationNode = {
      getObjectByName: (name) => (name === 'WorkstationDesks' ? { name, ...desksF12, isInstancedMesh: true } : undefined),
    }
    const tick2 = driveStation(drive, sceneF12, true, 'floor', 1 + EXPLODE_DURATION_S)
    expect(drive.captured).toBe(true)
    expect(tick2.progress).toBe(1)
    expect(desksF12.array[16 + 14]).toBeGreaterThan(2.2)

    // 切换到工位数不同的新楼层（3 张工位）：自动清空旧层缓存并重新捕获全部 3 张工位
    const desksF7 = sinkFrom([identityAt(0, 0, 0), identityAt(0, 0, 2.2), identityAt(0, 0, 4.4)])
    const sceneF7: StationNode = {
      getObjectByName: (name) => (name === 'WorkstationDesks' ? { name, ...desksF7, isInstancedMesh: true } : undefined),
    }
    driveStation(drive, sceneF7, true, 'floor', 3)
    const doneF7 = driveStation(drive, sceneF7, true, 'floor', 3 + EXPLODE_DURATION_S)
    expect(doneF7.progress).toBe(1)
    expect(doneF7.count).toBe(3)
    expect(desksF7.array[32 + 14]).toBeGreaterThan(4.4)
    resetStationExplodeMotion()
  })
})

describe('工位进度', () => {
  it('离开楼层立刻收拢，楼层时钟不被工位带着走', () => {
    resetExplodeMotion()
    resetStationExplodeMotion()
    const floor = stepExplodeMotion(true, 'building', 3)
    expect(floor).toEqual({ progress: 0, animating: true })
    const opened = stepStationExplodeMotion(true, 'floor', 4)
    expect(opened).toEqual({ progress: 0, animating: true })
    const mid = stepStationExplodeMotion(true, 'floor', 4 + EXPLODE_DURATION_S / 2)
    expect(mid.progress).toBeCloseTo(explodeProgress(0, 1, EXPLODE_DURATION_S / 2), 5)
    expect(mid.animating).toBe(true)
    const left = stepStationExplodeMotion(true, 'building', 4 + EXPLODE_DURATION_S / 2 + 0.01)
    expect(left).toEqual({ progress: 0, animating: false })
    const floorStill = stepExplodeMotion(true, 'building', 3 + EXPLODE_DURATION_S)
    expect(floorStill.progress).toBe(1)
    resetExplodeMotion()
    resetStationExplodeMotion()
  })

  it('单层里 0.8 秒落在 1，落定后不再写矩阵', () => {
    resetStationExplodeMotion()
    let settled = false
    let captured = false
    let posed = false
    const start = stationTick(posed, captured, settled, true, 'floor', 8)
    posed = start.posed
    captured = start.captured
    settled = start.settled
    expect(start.write).toBe(true)
    expect(start.capture).toBe(true)
    expect(start.motion.animating).toBe(true)
    const done = stationTick(posed, captured, settled, true, 'floor', 8 + EXPLODE_DURATION_S, start.written)
    posed = done.posed
    captured = done.captured
    settled = done.settled
    expect(done.motion).toEqual({ progress: 1, animating: false })
    expect(done.write).toBe(true)
    expect(done.written).toBe(1)
    const held = stationTick(posed, captured, settled, true, 'floor', 8 + EXPLODE_DURATION_S + 2, done.written)
    expect(held.write).toBe(false)
    expect(held.motion.progress).toBe(1)
    const away = stationTick(held.posed, held.captured, held.settled, true, 'site', 30, held.written)
    expect(away).toMatchObject({ write: true, posed: false, captured: false, settled: false })
    expect(away.motion.progress).toBe(0)
    expect(away.written).toBeNaN()
    resetStationExplodeMotion()
  })

  it('拖滑杆时每个新进度都写一批，同一进度停住不再写', () => {
    resetStationExplodeMotion()
    const hint = globalThis as { __ea?: number; __es?: boolean }
    hint.__es = true
    try {
      hint.__ea = 0.3
      const first = stationTick(false, false, false, true, 'floor', 2)
      expect(first).toMatchObject({ write: true, capture: true, settled: true, written: 0.3 })
      expect(first.motion).toEqual({ progress: 0.3, animating: false })
      hint.__ea = 0.55
      const second = stationTick(first.posed, first.captured, first.settled, true, 'floor', 2.02, first.written)
      expect(second).toMatchObject({ write: true, capture: false, settled: true, written: 0.55 })
      const still = stationTick(second.posed, second.captured, second.settled, true, 'floor', 2.04, second.written)
      expect(still).toMatchObject({ write: false, capture: false, written: 0.55 })
      hint.__ea = 0.9
      const third = stationTick(still.posed, still.captured, still.settled, true, 'floor', 2.06, still.written)
      expect(third).toMatchObject({ write: true, capture: false, written: 0.9 })
      expect(third.motion.progress).toBe(0.9)
    } finally {
      delete hint.__ea
      delete hint.__es
      resetStationExplodeMotion()
    }
  })
})

describe('场景驱动', () => {
  it('桌椅徽标同源进度，每帧每个网格只 needsUpdate 一次，离开楼层写回 rest', () => {
    resetStationExplodeMotion()
    resetExplodePickForTests()
    const desks = sinkFrom([identityAt(0, 0, 0), identityAt(2, 0, 2.2)])
    const chairs = sinkFrom([identityAt(0, 0, 0, 0.2), identityAt(2, 0, 2.2, 0.2)])
    const badges = sinkFrom([identityAt(2, 1.88, 2.2)])
    let spheres = 0
    const markSphere = () => {
      spheres += 1
    }
    const labelZ = [0, 2.2]
    const members = labelZ.map((z) => ({
      matrix: { elements: identityAt(3, 1.2, z).elements },
      matrixAutoUpdate: true,
      matrixWorldNeedsUpdate: false,
    }))
    let syncs = 0
    const scene: StationNode = {
      getObjectByName(name: string) {
        if (name === 'WorkstationDesks') return { name, ...desks, isInstancedMesh: true, computeBoundingSphere: markSphere }
        if (name === 'WorkstationChairs') return { name, ...chairs, isInstancedMesh: true, computeBoundingSphere: markSphere }
        if (name === 'DeviceBadges') return { name, ...badges, isInstancedMesh: true, computeBoundingSphere: markSphere }
        if (name === 'RoomLabelBatchedText') return { name, _members: members, sync: () => { syncs += 1 } }
        return undefined
      },
    }
    const drive = createStationDrive()
    const start = driveStation(drive, scene, true, 'floor', 1)
    expect(start.animating).toBe(true)
    expect(start.needsUpdate).toBe(3)
    expect(spheres).toBe(3)
    expect(explodePickProbe()).toMatchObject({ built: 0, animating: true, refreshed: 3 })
    expect(desks.needs).toBe(1)
    expect(chairs.needs).toBe(1)
    expect(badges.needs).toBe(1)
    expect(syncs).toBe(1)
    expect(desks.instanceMatrix.usage).toBe(STATION_DYNAMIC_DRAW)
    desks.needs = 0
    chairs.needs = 0
    badges.needs = 0
    const done = driveStation(drive, scene, true, 'floor', 1 + EXPLODE_DURATION_S)
    expect(done.progress).toBe(1)
    expect(done.animating).toBe(false)
    expect(done.needsUpdate).toBe(3)
    expect(spheres).toBe(6)
    expect(explodePickProbe().built).toBe(0)
    const deskShift = translation(desks.array, 1).z - 2.2
    const badgeShift = translation(badges.array, 0).z - 2.2
    const labelShift = (members[1]?.matrix.elements[14] ?? 0) - 2.2
    expect(badgeShift).toBeCloseTo(deskShift, 5)
    expect(labelShift).toBeCloseTo(deskShift, 5)
    expect(chairs.array[0]).toBeCloseTo(Math.cos(0.2), 5)
    const held = driveStation(drive, scene, true, 'floor', 1 + EXPLODE_DURATION_S + 1)
    expect(held.needsUpdate).toBe(0)
    expect(held.progress).toBe(1)
    expect(spheres).toBe(6)
    expect(explodePickProbe()).toMatchObject({ built: 0, animating: false })
    desks.needs = 0
    const left = driveStation(drive, scene, true, 'building', 9)
    expect(left.progress).toBe(0)
    expect(left.animating).toBe(false)
    expect(translation(desks.array, 0)).toEqual({ x: 0, z: 0 })
    expect(translation(desks.array, 1)).toEqual({ x: 2, z: 2.2 })
    expect(translation(badges.array, 0).z).toBeCloseTo(2.2, 5)
    expect(members[1]?.matrix.elements[14]).toBeCloseTo(2.2, 5)
    expect(members[1]?.matrixAutoUpdate).toBe(true)
    expect(desks.needs).toBe(1)
    expect(spheres).toBe(9)
    expect(explodePickProbe().built).toBe(0)
    resetStationExplodeMotion()
    resetExplodePickForTests()
  })

  it('圆标和标签记下 rest 后跟同一进度，每个圆标网格只 needsUpdate 一次', () => {
    resetExplodeMotion()
    resetStationExplodeMotion()
    const desks = sinkFrom([identityAt(0, 0, 0), identityAt(2, 0, 2.2)])
    const badges = sinkFrom([identityAt(2, 1.88, 2.2)])
    const badgeNode = {
      name: 'DeviceBadges',
      ...badges,
      isInstancedMesh: true,
      userData: {
        badgePoseOwned: true,
        badgeFloorId: 'F4',
        badgeRests: [{ x: 2, y: 1.88, z: 2.2 }],
      },
    }
    const members = [
      {
        matrix: { elements: identityAt(3.4, 1.2, 2.05).elements },
        matrixAutoUpdate: true,
        matrixWorldNeedsUpdate: false,
        position: {
          x: 3.4,
          y: 1.2,
          z: 2.05,
          set(x: number, y: number, z: number) {
            this.x = x
            this.y = y
            this.z = z
          },
        },
        updateMatrix() {
          this.matrix.elements[12] = this.position.x
          this.matrix.elements[13] = this.position.y
          this.matrix.elements[14] = this.position.z
        },
        userData: {
          labelPoseOwned: true,
          inheritFloorLift: true,
          explodeRest: [3.4, 1.2, 2.05] as [number, number, number],
          explodeAnchor: [3, 2.2] as [number, number],
        },
      },
    ]
    const scene: StationNode = {
      getObjectByName(name: string) {
        if (name === 'WorkstationDesks') return { name, ...desks, isInstancedMesh: true }
        if (name === 'DeviceBadges') return badgeNode
        if (name === 'RoomLabelBatchedText') return { name, _members: members }
        return undefined
      },
    }
    const drive = createStationDrive()
    driveStation(drive, scene, true, 'floor', 5)
    desks.needs = 0
    badges.needs = 0
    const done = driveStation(drive, scene, true, 'floor', 5 + EXPLODE_DURATION_S)
    expect(done.progress).toBe(1)
    expect(badges.needs).toBe(1)
    const deskShift = translation(desks.array, 1).z - 2.2
    const badgeShift = translation(badges.array, 0).z - 2.2
    expect(badgeShift).toBeCloseTo(deskShift, 5)
    expect(translation(badges.array, 0).x).toBeCloseTo(2, 5)
    expect(badges.array[13]).toBeCloseTo(1.88, 5)
    const labelShift = (members[0]?.matrix.elements[14] ?? 0) - 2.05
    expect(labelShift).toBeCloseTo(deskShift, 5)
    expect(members[0]?.matrix.elements[12]).not.toBeCloseTo(3, 5)
    const held = driveStation(drive, scene, true, 'floor', 5 + EXPLODE_DURATION_S + 1)
    expect(held.needsUpdate).toBe(0)
    expect(badges.needs).toBe(1)
    resetExplodeMotion()
    resetStationExplodeMotion()
  })

  it('单层收拢这一帧就落到 rest，圆标不再停在 cubic.out 尾巴上', () => {
    resetExplodeMotion()
    resetStationExplodeMotion()
    const desks = sinkFrom([identityAt(0, 0, 0), identityAt(2, 0, 2.2)])
    const badges = sinkFrom([identityAt(2, 1.88, 2.2)])
    const badgeNode = {
      name: 'DeviceBadges',
      ...badges,
      isInstancedMesh: true,
      userData: {
        badgePoseOwned: true,
        badgeFloorId: 'F4',
        badgeRests: [{ x: 2, y: 1.88, z: 2.2 }],
      },
    }
    const scene: StationNode = {
      getObjectByName(name: string) {
        if (name === 'WorkstationDesks') return { name, ...desks, isInstancedMesh: true }
        if (name === 'DeviceBadges') return badgeNode
        return undefined
      },
    }
    const drive = createStationDrive()
    driveStation(drive, scene, true, 'floor', 5)
    driveStation(drive, scene, true, 'floor', 5 + EXPLODE_DURATION_S)
    const closed = driveStation(drive, scene, false, 'floor', 5 + EXPLODE_DURATION_S + 0.05)
    expect(closed.progress).toBe(0)
    expect(closed.animating).toBe(false)
    expect(closed.active).toBe(false)
    const badge = translation(badges.array, 0)
    const desk = translation(desks.array, 1)
    expect(Math.abs(badge.x - 2)).toBeLessThanOrEqual(0.08)
    expect(Math.abs(badge.z - 2.2)).toBeLessThanOrEqual(0.08)
    expect(Math.abs((badges.array[13] ?? 0) - 1.88)).toBeLessThanOrEqual(0.08)
    expect(Math.abs(desk.x - 2)).toBeLessThanOrEqual(0.08)
    expect(Math.abs(desk.z - 2.2)).toBeLessThanOrEqual(0.08)
    resetExplodeMotion()
    resetStationExplodeMotion()
  })
})

describe('工位时钟空窗', () => {
  it('一次跳过几秒也只走一拍，丢掉的时间不在下一帧补上', () => {
    resetStationFrameClock()
    resetStationExplodeMotion()
    const drive = createStationDrive()
    const opened = driveStation(drive, undefined, true, 'floor', paceStationClock(3))
    expect(opened).toMatchObject({ progress: 0, animating: true })
    const jumped = driveStation(drive, undefined, true, 'floor', paceStationClock(3 + 6))
    expect(jumped.animating).toBe(true)
    expect(jumped.progress).toBeCloseTo(explodeProgress(0, 1, STATION_FRAME_STEP_S), 5)
    const follow = driveStation(drive, undefined, true, 'floor', paceStationClock(3 + 6 + 0.02))
    expect(follow.animating).toBe(true)
    expect(follow.progress).toBeGreaterThan(jumped.progress)
    expect(follow.progress).toBeCloseTo(explodeProgress(0, 1, STATION_FRAME_STEP_S + 0.02), 5)
    resetStationFrameClock()
    resetStationExplodeMotion()
  })

  it('帧距落在一拍以内时仍按真实时间在 0.8 秒收完', () => {
    resetStationFrameClock()
    resetStationExplodeMotion()
    const drive = createStationDrive()
    let elapsed = 1
    let stats = driveStation(drive, undefined, true, 'floor', paceStationClock(elapsed))
    let steps = 0
    while (stats.animating && steps < 40) {
      elapsed += 0.05
      stats = driveStation(drive, undefined, true, 'floor', paceStationClock(elapsed))
      steps += 1
    }
    expect(stats).toMatchObject({ progress: 1, animating: false })
    expect(steps).toBe(EXPLODE_DURATION_S / 0.05)
    expect(elapsed - 1).toBeCloseTo(EXPLODE_DURATION_S, 5)
    resetStationFrameClock()
    resetStationExplodeMotion()
  })

  it('空窗再大也要多帧才落到 1，纯函数的整段跳跃不变', () => {
    resetStationFrameClock()
    resetStationExplodeMotion()
    const drive = createStationDrive()
    let elapsed = 4
    let stats = driveStation(drive, undefined, true, 'floor', paceStationClock(elapsed))
    let steps = 0
    while (stats.animating && steps < 20) {
      elapsed += 5
      stats = driveStation(drive, undefined, true, 'floor', paceStationClock(elapsed))
      steps += 1
    }
    expect(steps).toBe(Math.ceil(EXPLODE_DURATION_S / STATION_FRAME_STEP_S))
    expect(stats).toMatchObject({ progress: 1, animating: false })
    const held = driveStation(drive, undefined, true, 'floor', paceStationClock(elapsed + 5))
    expect(held).toMatchObject({ progress: 1, animating: false })
    resetStationFrameClock()
    resetStationExplodeMotion()
    const direct = stepStationExplodeMotion(true, 'floor', 8)
    expect(stepStationExplodeMotion(true, 'floor', 8 + EXPLODE_DURATION_S)).toEqual({ progress: 1, animating: false })
    expect(direct.animating).toBe(true)
    resetStationExplodeMotion()
  })
})

describe('工位分包不进首屏', () => {
  it('接线在哈希前从 dock 摘掉，不新增依赖，楼层爆炸仍只改 position.y', () => {
    const dock = read('../viewmarks/dock.tsx')
    const plugin = read('../../scripts/stationExplodePlugin.ts')
    const vite = read('../../vite.config.ts')
    const pkg = JSON.parse(read('../../package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> }
    const explode = read('./explode.ts')
    const layout = read('../components/scene/ExplodedLayout.tsx')
    const mount = read('../station-explode/mount.ts')
    const drive = read('../station-explode/drive.ts')
    const math = read('./stationExplode.ts')

    expect(dock).toContain(STATION_EXPLODE_SOURCE_BLOCK)
    expect(dock.replace(STATION_EXPLODE_SOURCE_BLOCK, '')).not.toMatch(/mountStationExplode|station-explode\/mount/)
    expect(plugin).toContain(STATION_EXPLODE_SOURCE_BLOCK)
    expect(plugin).toMatch(/name: 'station-explode-after-hash'/)
    expect(plugin).toMatch(/assets\/StationExplode\.js/)
    expect(vite).toMatch(/stationExplodeAfterHash/)
    expect(vite.indexOf('documentWatchAfterHash()')).toBeLessThan(vite.indexOf('stationExplodeAfterHash()'))
    expect(explode).toMatch(/function stepStationExplodeMotion/)
    expect(explode).toMatch(/view !== 'floor'/)
    expect(layout).not.toMatch(/setMatrixAt\(/)
    expect(layout).toMatch(/position\.y/)
    expect(mount).toMatch(/internal\?\.subscribe\?\.\(ref, 0, root\.store\)/)
    expect(mount).toMatch(/bindStationView\(window/)
    expect(mount).not.toMatch(/from 'three'|from 'zustand'|gsap|anime|@react-spring/)
    expect(drive).not.toMatch(/from 'three'|from 'zustand'/)
    expect(drive).toMatch(/syncExplodeInstancePick/)
    expect(drive).toMatch(/allowBuild: !tick\.motion\.animating/)
    expect(drive).not.toMatch(/computeBoundsTree|disposeBoundsTree|three-mesh-bvh|\.refit\(/)
    const pick = read('./pick/explodePick.ts')
    expect(pick).not.toMatch(/from ['"]three['"]|from ['"]three-mesh-bvh['"]/)
    expect(pick).not.toMatch(/\.refit\s*\(/)
    expect(pick).toMatch(/allowBuild/)
    expect(math).not.toMatch(/from 'three'/)
    expect(mount).toMatch(/instanceMatrix|setMatrixAt/)
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    expect(deps.gsap).toBeUndefined()
    expect(deps.animejs).toBeUndefined()
    expect(deps['@react-spring/three']).toBeUndefined()
    expect(deps.three).toBe('0.186.1')
    expect(deps['@react-three/drei']).toBe('10.7.9')
  })
})

describe('离开单层卸工位按钮', () => {
  it('视图写成总览或蓝图时当场回调，停在单层或短暂缺值时不动', () => {
    const host: { __twinView?: string } = { __twinView: 'floor' }
    const left: string[] = []
    bindStationView(host, (view) => left.push(view))
    bindStationView(host, () => left.push('second'))
    host.__twinView = 'floor'
    host.__twinView = undefined
    expect(host.__twinView).toBeUndefined()
    expect(left).toEqual([])
    host.__twinView = 'building'
    expect(host.__twinView).toBe('building')
    expect(left).toEqual(['building'])
    host.__twinView = 'blueprint'
    expect(left).toEqual(['building', 'blueprint'])
  })
})
