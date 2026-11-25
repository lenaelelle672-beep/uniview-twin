import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { floorSpec } from '../data/floors'
import { getFloorPlan } from './cache'
import { buildPrebuiltInterior, buildPrebuiltInteriorSliced, peekPrebuiltInterior } from './floorInteriorMesh'
import { hydrateFloorFromDisk } from './hydrateForTests'
import { monitorGeometry } from '../scene/stage/geometry'
import { monitorMaterial } from '../scene/stage/materials'
import { workspaceFinish } from './workspaceFinish'
import { floorWallSlots } from './wallSlots'

describe('D283 各层室内几何', () => {
  it('同一层只建一次，墙和楼板留在缓存里', () => {
    hydrateFloorFromDisk('F2')
    const plan = getFloorPlan('F2')
    expect(plan).toBeTruthy()
    const first = buildPrebuiltInterior(floorSpec('F2'), plan!)
    const again = buildPrebuiltInterior(floorSpec('F2'), plan!)
    expect(again).toBe(first)
    expect(peekPrebuiltInterior('F2')).toBe(first)
    expect(first.content.getObjectByName('FloorSlab')).toBeTruthy()
    expect(first.content.getObjectByName('FloorPlate')).toBeTruthy()
    const walls = first.content.getObjectByName('FloorWalls') as { count?: number } | undefined
    expect(walls?.count).toBeGreaterThan(1000)
    expect(first.uploaded).toBe(false)
  })

  it('同一图纸复用墙段，新图纸独立计算玻璃和实体墙', () => {
    hydrateFloorFromDisk('F12')
    const plan = getFloorPlan('F12')!
    const slots = floorWallSlots(plan)
    expect(floorWallSlots(plan)).toBe(slots)
    const updated: typeof plan = { ...plan, walls: [
      { kind: 'glass', a: [0, 0], b: [3, 4] },
      { kind: 'core-wall', a: [0, 0], b: [0, 2] },
    ] }
    const next = floorWallSlots(updated)
    expect(next.glassWalls).toEqual([{ x: 1.5, z: 2, rot: Math.atan2(-4, 3), sx: 5, sz: 0.05 }])
    expect(next.opaqueWalls).toEqual([{ x: 0, z: 1, rot: -Math.PI / 2, sx: 2, sz: 0.12 }])
    expect(floorWallSlots(plan)).toBe(slots)
  })

  it('F12 预建复用同一套家具，状态着色只画在屏幕上', async () => {
    hydrateFloorFromDisk('F12')
    const plan = getFloorPlan('F12')!
    const built = await buildPrebuiltInteriorSliced(floorSpec('F12'), plan, async () => {})
    const finish = workspaceFinish('F12')!
    expect(built.monitors?.geometry).toBe(finish.monitor)
    expect(built.monitors?.material).toBe(monitorMaterial)
    expect(built.monitors?.count).toBe(plan.desks.length)
    expect(finish.monitor.getAttribute('position').count).toBe(24)
    expect(finish.monitor.getAttribute('position').array).toEqual(monitorGeometry.getAttribute('position').array.slice(0, 72))
    expect(workspaceFinish('F7')).toBeUndefined()
  })

  it('预热走主场景 compileAsync，上传不绘制，外壳裁切平面数为 1', () => {
    const prewarm = readFileSync(new URL('../scene/stage/prewarmFloorInterior.ts', import.meta.url), 'utf8')
    const shell = readFileSync(new URL('../scene/stage/shellClipCompile.ts', import.meta.url), 'utf8')
    expect(prewarm).toMatch(/INTERIOR_PREWARM_AFTER_FIRST_MS = 2600/)
    expect(prewarm).toMatch(/compileAsync\(root, camera, scene\)/)
    expect(prewarm).toMatch(/__twinScene/)
    expect(prewarm).toMatch(/glyphTimingProbeEnabled/)
    expect(prewarm).toMatch(/uploadObject/)
    const clipped = shell.slice(shell.indexOf('async function compileClippedShellMaterialsNow'))
    expect(clipped).not.toMatch(/compileInteriorMaterials/)
    expect(clipped).toMatch(/localClippingEnabled = true/)
    expect(clipped).toMatch(/compileWithScene\(renderer, group, camera, mainScene\)/)
    expect(clipped).toMatch(/planes: planes\.length/)
  })
})