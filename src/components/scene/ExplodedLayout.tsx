import { useFrame, useThree } from '@react-three/fiber'
import { useRef } from 'react'
import type { Object3D } from 'three'
import { listFloorSpecs } from '../../data/floors'
import { explodeOffset, floorWorldSpan, stepExplodeMotion } from '../../scene/explode'
import { useTwinStore } from '../../store/store'

const specs = listFloorSpecs()

/**
 * 爆炸只改各层 group 的 position.y（屋面跟着顶层走）。
 * 不新增网格。离开总览时立刻回到原位，避免单层剖切对着错位的外壳。
 * 工位不在这里改 position。工位矩阵由晚加载分包写到已有实例上。
 */
export function ExplodedLayout() {
  const scene = useThree((state) => state.scene)
  const invalidate = useThree((state) => state.invalidate)
  const cache = useRef(new Map<string, Object3D>())
  const wake = useRef(0)
  const finsMoved = useRef(false)

  const askFrame = () => {
    if (wake.current) return
    // demand 下，当前 useFrame 里同步 invalidate 不一定能排到下一帧。
    wake.current = requestAnimationFrame(() => {
      wake.current = 0
      invalidate()
    })
  }

  useFrame(({ clock }) => {
    const { exploded, view } = useTwinStore.getState()
    const target = exploded && view === 'building' ? 1 : 0
    // 与徽标共用 stepExplodeMotion。同一帧再调一次，进度不变。
    const { progress, animating } = stepExplodeMotion(exploded, view, clock.elapsedTime)
    // 这一帧已经把外壳写到终点。再补一帧会拖过截图，落进停稳窗。
    if (animating) askFrame()
    const floors: NonNullable<Window['__twinExplode']>['floors'] = []

    specs.forEach((spec, index) => {
      const name = spec.id === 'B1' ? 'B1' : `FloorShell-${spec.id}`
      const object = resolve(scene, cache.current, name)
      const offset = explodeOffset(index, progress)
      if (object) object.position.y = restY(object) + offset
      if (spec.level > 0 && (progress > 0 || finsMoved.current)) {
        const fins = resolve(scene, cache.current, `FloorFins-${spec.id}`)
        if (fins) fins.position.y = restY(fins) + offset
      }
      const span = floorWorldSpan(spec.elevation, spec.height, index, progress)
      floors.push({ id: spec.id, offset, groupY: object?.position.y ?? null, ...span })
    })

    finsMoved.current = progress > 0

    const roof = resolve(scene, cache.current, 'RoofAssembly')
    const roofOffset = explodeOffset(specs.length - 1, progress)
    if (roof) roof.position.y = restY(roof) + roofOffset

    let gap = Number.POSITIVE_INFINITY
    for (let index = 0; index < floors.length - 1; index += 1) {
      gap = Math.min(gap, floors[index + 1].bottom - floors[index].top)
    }

    window.__twinExplode = {
      progress,
      exploded: target === 1 && progress === 1,
      gap,
      overlap: gap < -0.001,
      floors,
    }
  })

  return null
}

function resolve(scene: Object3D, cache: Map<string, Object3D>, name: string) {
  const cached = cache.get(name)
  if (cached?.parent) return cached
  const found = scene.getObjectByName(name)
  if (found) cache.set(name, found)
  else cache.delete(name)
  return found
}

function restY(object: Object3D) {
  if (typeof object.userData.explodeRestY !== 'number') {
    object.userData.explodeRestY = object.position.y
  }
  return object.userData.explodeRestY as number
}
