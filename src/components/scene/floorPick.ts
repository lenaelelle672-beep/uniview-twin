import type { ThreeEvent } from '@react-three/fiber'
import { useTwinStore } from '../../store/store'

/** 父级 hidden 时子网格仍能被点到。顺着父级看，有一个隐藏就不接这下。 */
export function ancestorVisible(object: { visible: boolean; parent: unknown } | null): boolean {
  for (let node = object; node; node = node.parent as typeof object) {
    if (!node.visible) return false
  }
  return object != null
}

export function useFloorActions(floorId: string) {
  const setSelectedFloor = useTwinStore((state) => state.setSelectedFloor)
  const emitFloorFly = useTwinStore((state) => state.emitFloorFly)
  const enterFloor = useTwinStore((state) => state.enterFloor)

  const select = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 2) return
    if (!ancestorVisible(event.object)) return
    event.stopPropagation()
    setSelectedFloor(floorId)
  }

  return {
    onClick: select,
    onDoubleClick: (event: ThreeEvent<MouseEvent>) => {
      if (event.delta > 2) return
      if (!ancestorVisible(event.object)) return
      event.stopPropagation()
      emitFloorFly(floorId)
      enterFloor(floorId)
    },
  }
}
