import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { floorSpec } from '../data/floors'
import { getFloorPlan } from './cache'
import { buildPrebuiltInterior, buildPrebuiltInteriorSliced, peekPrebuiltInterior } from './floorInteriorMesh'
import { hydrateFloorFromDisk } from './hydrateForTests'
import { MONITOR_SCREEN_PATCHES, monitorGeometry } from '../scene/stage/geometry'
import { monitorMaterial } from '../scene/stage/materials'
import { MONITOR_SCREEN_KEY, workspaceFinish } from './workspaceFinish'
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
    expect(workspaceFinish('F7')).toBe(finish)
    expect(workspaceFinish('B1')).toBe(finish)
    expect(workspaceFinish('')).toBeUndefined()
  })

  it('状态屏只换着色器：正面画屏幕界面，中间取样区保持纯状态色，其余面是机壳', () => {
    workspaceFinish('F12')
    expect(monitorMaterial.customProgramCacheKey()).toBe(MONITOR_SCREEN_KEY)
    const shader = {
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <opaque_fragment>',
    }
    ;(monitorMaterial.onBeforeCompile as unknown as (next: typeof shader) => void)(shader)
    expect(shader.vertexShader).toContain('vTwinScreen = vec3(uv, step(0.5, normal.z));')
    expect(shader.fragmentShader).toContain('mix(tsCase, mix(tsUi, tsCase, tsBezel), vTwinScreen.z)')
    // 界面元素的起点都在取样面片之外。面片最外到半幅的 0.26 + 0.2 = 0.46。
    const reach = Math.max(...MONITOR_SCREEN_PATCHES.flatMap((patch) => [Math.abs(patch.u) + patch.su, Math.abs(patch.v) + patch.sv]))
    expect(reach).toBeCloseTo(0.46)
    const starts = [
      ...shader.fragmentShader.matchAll(/smoothstep\((-?\d\.\d+) - tsw\.[xy], -?\d\.\d+ \+ tsw\.[xy], ts(?:q|Edge)\./g),
    ].map((hit) => Math.abs(Number(hit[1])))
    expect(starts).toHaveLength(5)
    for (const start of starts) expect(start).toBeGreaterThan(reach + 0.08)
    // 正面法线后仰之后 z 仍然过半，顶面和底面不过半。
    const normals = workspaceFinish('F12')!.monitor.getAttribute('normal')
    const front = new Set<number>()
    for (let index = 0; index < normals.count; index += 1) if (normals.getZ(index) > 0.5) front.add(index)
    expect(front.size).toBe(4)
    expect(monitorMaterial.toneMapped).toBe(false)
    expect(monitorMaterial.vertexColors).toBe(false)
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