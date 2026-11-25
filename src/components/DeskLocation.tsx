import { useEffect, useState } from 'react'
import { isFloorHydrated } from '../floors/cache'
import { loadFloorPlan } from '../floors/loadFloor'
import { formatWorkstationPlace, resolveWorkstationRef } from '../locate/ref'

export default function DeskLocation({ deskId }: { deskId: string }) {
  const floorId = resolveWorkstationRef(deskId)?.floorId
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const ready = floorId === 'B1' || (!!floorId && isFloorHydrated(floorId))
  useEffect(() => {
    if (!floorId || ready) return
    let active = true
    void loadFloorPlan(floorId).then(
      () => { if (active) setLoadState('ready') },
      () => { if (active) setLoadState('failed') },
    )
    return () => { active = false }
  }, [floorId, ready])
  if (!floorId) return null
  return (
    <dl className="detail-list">
      <div>
        <dt>位置</dt>
        <dd>{loadState === 'failed' && !ready ? '图纸加载失败' : formatWorkstationPlace(floorId, deskId)}</dd>
      </div>
    </dl>
  )
}
