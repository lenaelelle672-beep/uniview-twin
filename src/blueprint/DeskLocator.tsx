import type { PlanBounds, PlanDesk } from './plan'

/** Draw last so adjacent desk symbols and the minimap camera cone stay below the target. */
export function DeskLocator({ desk, bounds, compact = false, zoom = 1 }: {
  desk: PlanDesk
  bounds: PlanBounds
  compact?: boolean
  zoom?: number
}) {
  const x = desk.x - bounds.minX
  const y = desk.z - bounds.minZ
  const unit = Math.max(bounds.width, bounds.depth) / (compact ? 65 : 225) / zoom
  const label = desk.code ?? desk.id
  const width = (label.length * 2.5 + 4) * unit
  const height = 6.5 * unit
  const labelX = Math.min(Math.max(x - width / 2, 0), bounds.width - width)
  const above = y > height + 4 * unit
  const labelY = above ? y - height - 4 * unit : y + 4 * unit
  return (
    <g data-desk-locator={desk.id} pointerEvents="none" aria-hidden="true">
      {!compact && (
        <>
          <line x1={x} y1={y} x2={x} y2={above ? labelY + height : labelY} stroke="#5031a5" strokeWidth={unit} />
          <rect x={labelX} y={labelY} width={width} height={height} rx={1.4 * unit}
            fill="#322463" stroke="white" strokeWidth={0.5 * unit} />
          <text x={labelX + width / 2} y={labelY + height / 2} textAnchor="middle" dominantBaseline="central"
            fontFamily="system-ui, sans-serif" fontWeight="700" fontSize={3.7 * unit} fill="white">{label}</text>
        </>
      )}
      <circle cx={x} cy={y} r={1.7 * unit} stroke="white" strokeWidth={1.6 * unit} fill="none" />
      <circle cx={x} cy={y} r={1.7 * unit} stroke="#633ace" strokeWidth={0.85 * unit} fill="none" />
    </g>
  )
}
