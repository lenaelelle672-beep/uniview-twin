import { memo, useEffect, useMemo, useState } from 'react'
import { floorSpec, isFloorId } from '../data/floors'
import { statusLabel } from '../alarms/labels'
import { isFloorHydrated } from '../floors/cache'
import { loadFloorPlan } from '../floors/loadFloor'
import { DEVICE_STATUSES } from '../types'
import { STATUS_SHAPE } from '../scene/stage/status'
import { useTwinStore } from '../store/store'
import { referenceLayoutFloor } from '../floors/source'
import { EMPTY_DESK_LABEL, deskStatusLabel, floorPlanGeometry, planDesks, type PlanBounds, type PlanDesk } from './plan'
import { DeskLocator } from './DeskLocator'
import { StatusMark } from './StatusMark'
import './blueprint.css'

const MARK_M = 0.46
const ZOOM_MIN = 1
const ZOOM_MAX = 4

function worldX(x: number, bounds: PlanBounds) {
  return x - bounds.minX
}

function worldY(z: number, bounds: PlanBounds) {
  return z - bounds.minZ
}

export function BlueprintView() {
  const selectedFloor = useTwinStore((state) => state.selectedFloor)
  return <FloorBlueprint key={selectedFloor} selectedFloor={selectedFloor} />
}

function FloorBlueprint({ selectedFloor }: { selectedFloor: string | null }) {
  const focusedDeskId = useTwinStore((state) => state.focusedDeskId)
  const desks = useTwinStore((state) => state.desks)
  const devices = useTwinStore((state) => state.devices)
  const floors = useTwinStore((state) => state.floors)
  const selectDesk = useTwinStore((state) => state.selectDesk)
  const [zoom, setZoom] = useState(1)
  const [planLoad, setPlanLoad] = useState<{ floor: string; failed: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const planReady = selectedFloor === 'B1' || (selectedFloor !== null && isFloorHydrated(selectedFloor))
  const marks = useMemo(
    () => (selectedFloor && planReady ? planDesks(selectedFloor, desks, devices) : []),
    [selectedFloor, planReady, desks, devices],
  )

  useEffect(() => {
    if (!selectedFloor || !isFloorId(selectedFloor) || planReady) return
    let cancelled = false
    setPlanLoad(null)
    void loadFloorPlan(selectedFloor).then(
      () => {
        if (!cancelled) setPlanLoad({ floor: selectedFloor, failed: false })
      },
      () => {
        if (!cancelled) setPlanLoad({ floor: selectedFloor, failed: true })
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt, planReady, selectedFloor])

  if (!selectedFloor || !isFloorId(selectedFloor)) {
    return (
      <div className="blueprint" role="region" aria-label="蓝图视图">
        <p className="blueprint-empty">请选择左侧楼层。</p>
      </div>
    )
  }

  if (!planReady) {
    const failed = planLoad?.floor === selectedFloor && planLoad.failed
    return (
      <div className="blueprint" role="region" aria-label="蓝图视图">
        <div className="blueprint-empty">
          <p role="status">{failed ? `${selectedFloor} 图纸加载失败。` : `正在加载 ${selectedFloor} 图纸…`}</p>
          {failed && <button type="button" onClick={() => setAttempt((value) => value + 1)}>重试</button>}
        </div>
      </div>
    )
  }

  const spec = floorSpec(selectedFloor)
  const floor = floors.find((item) => item.id === selectedFloor)
  const geometry = floorPlanGeometry(selectedFloor)
  const { bounds } = geometry
  const target = marks.find((mark) => mark.id === focusedDeskId)
  const counts = { online: 0, idle: 0, alarm: 0, offline: 0, empty: 0 }
  for (const mark of marks) {
    if (mark.status === null) counts.empty += 1
    else counts[mark.status] += 1
  }
  const title = floor ? `${floor.id} · ${floor.name}` : `${spec.id} · ${spec.name}`
  const referenceFloor = referenceLayoutFloor(selectedFloor)
  const planLabel = referenceFloor
    ? `${title} 参考布局，复用 ${referenceFloor}，非本层图纸，${marks.length} 个工位`
    : `${title} 平面蓝图，${marks.length} 个工位`

  return (
    <div
      className="blueprint"
      role="region"
      aria-label="蓝图视图"
      data-blueprint-floor={selectedFloor}
      data-blueprint-reference-floor={referenceFloor ?? undefined}
    >
      <div className="blueprint-toolbar">
        <p>
          {title}
          <span className="blueprint-count">工位 {marks.length}</span>
          {referenceFloor && (
            <span className="blueprint-count" role="note">
              参考布局（复用 {referenceFloor}，非本层图纸）
            </span>
          )}
        </p>
        <div className="blueprint-zoom" role="group" aria-label="蓝图缩放">
          <button type="button" aria-label="缩小蓝图" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((value) => clampZoom(value / 1.25))}>
            缩小
          </button>
          <button type="button" aria-label="放大蓝图" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((value) => clampZoom(value * 1.25))}>
            放大
          </button>
          <button type="button" aria-label="蓝图适应窗口" onClick={() => setZoom(1)}>
            适应
          </button>
        </div>
      </div>
      <div className={zoom > 1 ? 'blueprint-scroll is-zoomed' : 'blueprint-scroll'} style={{ ['--zoom' as string]: String(zoom) }}>
        <svg
          viewBox={`0 0 ${bounds.width} ${bounds.depth}`}
          role="img"
          aria-label={planLabel}
          data-desk-count={marks.length}
          data-status-online={counts.online}
          data-status-idle={counts.idle}
          data-status-alarm={counts.alarm}
          data-status-offline={counts.offline}
          data-status-empty={counts.empty}
        >
          {geometry.slab ? (
            <polygon
              points={geometry.slab.map(([x, z]) => `${worldX(x, bounds)},${worldY(z, bounds)}`).join(' ')}
              className="plan-plate"
            />
          ) : (
            <rect
              x={worldX(geometry.outline.x0, bounds)}
              y={worldY(geometry.outline.z0, bounds)}
              width={geometry.outline.x1 - geometry.outline.x0}
              height={geometry.outline.z1 - geometry.outline.z0}
              className="plan-plate"
            />
          )}
          {geometry.atrium && (
            <ellipse
              cx={worldX(geometry.atrium.cx, bounds)}
              cy={worldY(geometry.atrium.cz, bounds)}
              rx={geometry.atrium.rx}
              ry={geometry.atrium.rz}
              className="plan-atrium"
            />
          )}
          {geometry.fan && (
            <polygon
              points={geometry.fan.map(([x, z]) => `${worldX(x, bounds)},${worldY(z, bounds)}`).join(' ')}
              className="plan-fan"
            />
          )}
          {geometry.rooms.map((room, index) => {
            const x = worldX(room.x0, bounds)
            const y = worldY(room.z0, bounds)
            const width = room.x1 - room.x0
            const height = room.z1 - room.z0
            const fontSize = Math.min(1.35, width * 0.22, height * 0.42)
            return (
              <g key={`${room.name}-${index}`}>
                <rect x={x} y={y} width={width} height={height} className="plan-room" />
                <text x={x + width / 2} y={y + height / 2} className="plan-label" fontSize={fontSize}>
                  {room.name}
                </text>
              </g>
            )
          })}
          {geometry.wallPath && (
            <path
              className="plan-wall"
              d={geometry.wallPath}
              transform={`translate(${-bounds.minX} ${-bounds.minZ})`}
              stroke="#3d4c5c"
              strokeWidth={0.16}
            />
          )}
          {geometry.walls.map((wall, index) => (
            <rect
              key={`wall-${index}`}
              x={worldX(wall.x - wall.w / 2, bounds)}
              y={worldY(wall.z - wall.d / 2, bounds)}
              width={wall.w}
              height={wall.d}
              className="plan-wall"
            />
          ))}
          {geometry.columnPath && (
            <path
              className="plan-column"
              d={geometry.columnPath}
              transform={`translate(${-bounds.minX} ${-bounds.minZ})`}
            />
          )}
          {marks.map((mark) => (
            <DeskButton key={mark.id} mark={mark} x={worldX(mark.x, bounds)} y={worldY(mark.z, bounds)}
              selected={mark.id === focusedDeskId} selectDesk={selectDesk} />
          ))}
          {target && <DeskLocator desk={target} bounds={bounds} zoom={zoom} />}
        </svg>
      </div>
      <ul className="blueprint-legend" aria-label="工位状态图例">
        {DEVICE_STATUSES.map((status) => (
          <li key={status} data-legend={status}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <StatusMark status={status} cx={8} cy={8} size={4} />
            </svg>
            <span>
              {statusLabel(status)} {counts[status]}
            </span>
          </li>
        ))}
        <li data-legend="empty">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <StatusMark status={null} cx={8} cy={8} size={4} />
          </svg>
          <span>
            {EMPTY_DESK_LABEL} {counts.empty}
          </span>
        </li>
      </ul>
    </div>
  )
}

const DeskButton = memo(function DeskButton({ mark, x, y, selected, selectDesk }: {
  mark: PlanDesk
  x: number
  y: number
  selected: boolean
  selectDesk: (id: string) => void
}) {
  return (
    <g role="button" tabIndex={0} className="plan-desk" data-desk-id={mark.id}
      data-status={mark.status ?? 'empty'} data-shape={mark.status === null ? 'hollow' : STATUS_SHAPE[mark.status]}
      aria-label={`${mark.code ?? mark.id} ${deskStatusLabel(mark.status)}`} aria-pressed={selected}
      onClick={() => selectDesk(mark.id)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        selectDesk(mark.id)
      }}
    >
      <circle className="plan-hit" cx={x} cy={y} r={0.68} />
      <StatusMark status={mark.status} cx={x} cy={y} size={MARK_M} selected={selected} />
    </g>
  )
})

function clampZoom(value: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 1000) / 1000))
}
