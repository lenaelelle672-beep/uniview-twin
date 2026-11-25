import type { Color } from 'three'
import { ALARM_MARKER_ORDER, MONITOR_LAYER } from '../overlayOrder'
import { chairMaterial, deskMaterial, monitorMaterial } from './materials'
import type { Slot } from './layout'
import { deskChairGeometry, deskGeometry, monitorGeometry } from './geometry'
import { InstancedSlots } from './instancedSlots'
import { workspaceFinish } from '../../floors/workspaceFinish'

/** 真实工位。父级 Suspense 未就绪时不挂，楼板和外壳先留在外面。 */
export function WorkstationMeshes({ slots, colors, floorId }: { slots: Slot[]; colors: Color[]; floorId?: string }) {
  const finish = floorId ? workspaceFinish(floorId) : undefined
  return (
    <group name="Workstations">
      <InstancedSlots name="WorkstationDesks" geometry={finish?.desk ?? deskGeometry} material={finish?.deskFinish ?? deskMaterial} slots={slots} />
      <InstancedSlots name="WorkstationChairs" geometry={finish?.chair ?? deskChairGeometry} material={finish?.chairFinish ?? chairMaterial} slots={slots} />
      <InstancedSlots
        name="WorkstationMonitors"
        geometry={finish?.monitor ?? monitorGeometry}
        material={monitorMaterial}
        slots={slots}
        colors={colors}
        // 告警红屏和同网格里的其他状态共用这次绘制。单独一层，合成器之后再画。
        renderOrder={ALARM_MARKER_ORDER}
        layer={MONITOR_LAYER}
      />
    </group>
  )
}
