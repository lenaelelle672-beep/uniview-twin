import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useTwinStore } from '../../store/store'
import { HiddenLayer, useLayerShown } from '../layerGate'
import { ZONE_HEAT_LIFT, ZONE_HEAT_OPACITY, ZONE_HEAT_ORDER, buildZoneHeatGeometry, createZoneHeatMaterial } from './zoneHeat'

/**
 * 进层后的单 mesh 热力。几何按告警数着顶点色。
 * frameloop=demand：挂上、告警变了、卸下都要 invalidate，否则停在上一帧。
 * 卸下时丢掉几何和材质，回总览不留这块网格。
 */
function ZoneHeatMeshLive({ floorId }: { floorId: string }) {
  const liveAlarms = useTwinStore((state) => state.alarms)
  // 没有回放帧时仍走现网 alarms。有回放帧时把那一帧交给原来的几何函数。
  const playbackAlarms = useTwinStore((state) => state.alarmPlayback?.alarms)
  const alarms = playbackAlarms ?? liveAlarms
  const devices = useTwinStore((state) => state.devices)
  const invalidate = useThree((state) => state.invalidate)
  const geometry = useMemo(() => buildZoneHeatGeometry(floorId, alarms, devices), [alarms, devices, floorId])
  const material = useMemo(() => {
    const mat = createZoneHeatMaterial()
    // 实景单层降为 13% 建筑微透底釉，避免高饱和纯绿大色块淹没精密桌腿与地毯质感
    mat.opacity = 0.13
    return mat
  }, [])
  const lastProgress = useRef(0)

  useFrame(() => {
    const progress = Math.max(0, Math.min(1, window.__twinStationExplode?.progress ?? 0))
    if (Math.abs(progress - lastProgress.current) < 1e-4) return
    lastProgress.current = progress
    // 工位爆炸展开时柔和压低热力毯不透明度，避免遮盖精细桌椅与构件拆解引线。
    material.opacity = (ZONE_HEAT_OPACITY * 0.225) * (1 - 0.58 * progress)
  })

  useLayoutEffect(() => {
    invalidate()
    return () => {
      invalidate()
    }
  }, [geometry, invalidate])

  useLayoutEffect(() => {
    return () => {
      material.dispose()
    }
  }, [material])

  useLayoutEffect(() => {
    if (!geometry) return
    return () => {
      geometry.dispose()
    }
  }, [geometry])

  if (!geometry) return null
  const liftY = floorId === 'B1' ? ZONE_HEAT_LIFT : ZONE_HEAT_LIFT * 0.08
  return (
    <mesh
      name="ZoneHeat"
      geometry={geometry}
      material={material}
      position={[0, liftY, 0]}
      renderOrder={ZONE_HEAT_ORDER}
      raycast={() => null}
      castShadow={false}
      receiveShadow={false}
      dispose={null}
    />
  )
}

export function ZoneHeatMesh({ floorId }: { floorId: string }) {
  const on = useLayerShown('heat')
  if (!on) return <HiddenLayer />
  return <ZoneHeatMeshLive floorId={floorId} />
}
