import { useRef, useState } from 'react'
import { useTwinData } from '../data/useTwinData'
import { useTwinStore } from '../store/store'
import { useUrlSync } from '../url/useUrlSync'
import { AlarmDrawer } from './AlarmDrawer'
import { DetailPanel } from './DetailPanel'
import { FloorList, type PendingFloorSelection } from './FloorList'
import { Stage } from './Stage'
import { TopBar } from './TopBar'

export function UIShell() {
  useUrlSync()
  useTwinData()
  const [floorListOpen, setFloorListOpen] = useState(true)
  const [alarmOpen, setAlarmOpen] = useState(false)
  const pendingFloor = useRef<PendingFloorSelection | null>(null)

  return (
    <div className="app">
      <TopBar
        onViewChange={(view) => {
          if (view !== 'building') pendingFloor.current?.commit()
          useTwinStore.getState().setView(view)
        }}
        floorListOpen={floorListOpen}
        onToggleFloorList={() => setFloorListOpen((open) => !open)}
        alarmOpen={alarmOpen}
        onToggleAlarm={() => setAlarmOpen((open) => !open)}
      />
      <div className="workspace">
        <div className="floor-rail">
          <FloorList open={floorListOpen} pendingFloor={pendingFloor} />
        </div>
        <Stage />
        <DetailPanel />
        <AlarmDrawer open={alarmOpen} floorListOpen={floorListOpen} onClose={() => setAlarmOpen(false)} />
      </div>
    </div>
  )
}
