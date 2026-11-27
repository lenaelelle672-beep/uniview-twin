import { useLayoutEffect, useMemo, useRef } from 'react'
import { loadFloorPlan } from '../floors/loadFloor'
import { overviewFloorRows, stripFloorRows, writeFloorMarkerProbe } from '../scene/floorMarkers'
import { useTwinStore } from '../store/store'

interface FloorListProps {
  open: boolean
}

function prefetchFloorPlan(floorId: string) {
  // 预取失败后，实际打开图纸时仍可重新请求。
  if (floorId !== 'B1') void loadFloorPlan(floorId).catch(() => {})
}

/** 进层，接着把工位炸开。炸开的轮询和闩在晚挂文件里，不进首屏包。 */
function enterAndOpen(floor: { id: string }, fly: boolean) {
  const { emitFloorFly, enterFloor } = useTwinStore.getState()
  if (fly) emitFloorFly(floor.id)
  enterFloor(floor.id)
  void import('../floor-rail/openStations').then((mod) => mod.openStationExplode())
}

export function FloorList({ open }: FloorListProps) {
  const floors = useTwinStore((state) => state.floors)
  const view = useTwinStore((state) => state.view)
  const selectedFloor = useTwinStore((state) => state.selectedFloor)
  const hoveredFloor = useTwinStore((state) => state.hoveredFloor)
  const setHoveredFloor = useTwinStore((state) => state.setHoveredFloor)
  const listRef = useRef<HTMLDivElement>(null)
  const strip = !open
  // 总览和单层使用同一栏位宽度，进层不触发画布 resize（D273）。
  const compact = view === 'building' && open
  const rows = useMemo(() => overviewFloorRows(floors), [floors])
  const shown = strip ? stripFloorRows(rows) : rows

  useLayoutEffect(() => {
    writeFloorMarkerProbe(shown.length)
  }, [shown.length])

  useLayoutEffect(() => {
    if (!open || !selectedFloor || !listRef.current) return
    const target = listRef.current.querySelector<HTMLElement>(`[data-floor-id="${selectedFloor}"]`)
    target?.scrollIntoView({ block: 'nearest' })
  }, [open, selectedFloor, shown])

  const className = strip ? 'floor-panel is-strip' : compact ? 'floor-panel is-overview-compact' : 'floor-panel'

  return (
    <aside className={className} aria-label={strip ? '楼层窄条' : '楼层列表'}>
      {!strip && <div className="panel-title">楼层</div>}
      <div className="floor-items" ref={listRef}>
        {shown.map((floor) => {
          const selected = floor.id === selectedFloor
          const hovered = floor.id === hoveredFloor
          return (
            <button
              key={floor.id}
              type="button"
              className={`floor-item${selected ? ' is-selected' : ''}${hovered ? ' is-hovered' : ''}`}
              data-floor-id={floor.id}
              data-twin-floor-marker={floor.id}
              data-alarm={floor.alarmCount}
              data-offline={floor.offlineCount}
              aria-label={`${floor.id} ${floor.name}，告警 ${floor.alarmCount}，离线 ${floor.offlineCount}`}
              aria-pressed={selected}
              onClick={() => {
                prefetchFloorPlan(floor.id)
                const state = useTwinStore.getState()
                const overview = state.view === 'building'
                // 单层里换层，或总览炸开后再点已选中的那层：进层，接着炸开工位。
                if (state.view === 'floor' || (overview && state.exploded && state.selectedFloor === floor.id)) {
                  enterAndOpen(floor, overview)
                  return
                }
                // 总览第一下：选中这层并炸开全楼。蓝图里只选中。
                state.setSelectedFloor(floor.id)
                if (overview) state.setExploded(true)
              }}
              onDoubleClick={() => {
                enterAndOpen(floor, true)
                prefetchFloorPlan(floor.id)
              }}
              onMouseEnter={() => {
                setHoveredFloor(floor.id)
                prefetchFloorPlan(floor.id)
              }}
              onMouseLeave={() => setHoveredFloor(null)}
              onFocus={() => setHoveredFloor(floor.id)}
              onBlur={() => setHoveredFloor(null)}
            >
              <span className="floor-id">{floor.id}</span>
              {!compact && !strip && <span className="floor-name">{floor.name}</span>}
              <span className="floor-counts">
                {floor.alarmCount > 0 && <span className="count-alarm">{compact || strip ? floor.alarmCount : `告警 ${floor.alarmCount}`}</span>}
                {floor.offlineCount > 0 && (
                  <span className="count-offline">{compact || strip ? floor.offlineCount : `离线 ${floor.offlineCount}`}</span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </aside>
  )
}
