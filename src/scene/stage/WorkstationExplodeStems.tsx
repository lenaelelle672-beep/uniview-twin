import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferGeometry, Float32BufferAttribute, type InstancedMesh, LineBasicMaterial, LineSegments } from 'three'

const EMPTY_RAYCAST = () => {}
const MAX_DESKS = 400
const RING_SEGMENTS = 8
/** 每席最多 2 条构件引线（4 顶点）+ 告警席八角地面定位靶环（16 顶点）= 20 顶点。 */
const MAX_VERTS_PER_DESK = 4 + RING_SEGMENTS * 2
const UNIT_OCTAGON: ReadonlyArray<[number, number]> = Array.from({ length: RING_SEGMENTS }, (_, i) => {
  const angle = (i / RING_SEGMENTS) * Math.PI * 2
  return [Math.cos(angle), Math.sin(angle)]
})

/**
 * 单层工位爆炸 3D 状态双编码构件引线与告警地面靶环（仅 1 次 LineSegments 绘制调用，0 GC 分配）。
 * - 常规在线/空闲/离线席：绘制「支架→悬浮显示器」竖向轴线与「座椅后退轨迹」细线（青绿/蓝灰）；
 * - 告警席（红屏）：竖向光轴延伸衔接告警圆标，并在桌面正下方地面绘出八角珊瑚红定位靶环。
 */
export function WorkstationExplodeStems() {
  const scene = useThree((state) => state.scene)
  const lineRef = useRef<LineSegments>(null)
  const lastProgress = useRef(0)
  const lastFloor = useRef('')

  const geometry = useMemo(() => {
    const geom = new BufferGeometry()
    const totalFloats = MAX_DESKS * MAX_VERTS_PER_DESK * 3
    geom.setAttribute('position', new Float32BufferAttribute(new Float32Array(totalFloats), 3))
    geom.setAttribute('color', new Float32BufferAttribute(new Float32Array(totalFloats), 3))
    geom.setDrawRange(0, 0)
    return geom
  }, [])

  const material = useMemo(
    () =>
      new LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    [],
  )

  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  useFrame(() => {
    const line = lineRef.current
    if (!line) return
    const progress = window.__twinStationExplode?.progress ?? 0
    if (progress <= 0.02) {
      if (line.visible) line.visible = false
      lastProgress.current = 0
      return
    }
    line.visible = true
    const floorId = window.__twinInterior?.floorId ?? ''
    if (Math.abs(progress - lastProgress.current) < 1e-4 && floorId === lastFloor.current) return
    lastProgress.current = progress
    lastFloor.current = floorId

    const desks = scene.getObjectByName('WorkstationDesks') as InstancedMesh | undefined
    const chairs = scene.getObjectByName('WorkstationChairs') as InstancedMesh | undefined
    const monitors = scene.getObjectByName('WorkstationMonitors') as InstancedMesh | undefined
    const dArr = desks?.instanceMatrix?.array
    const cArr = chairs?.instanceMatrix?.array
    const mArr = monitors?.instanceMatrix?.array
    const colArr = monitors?.instanceColor?.array
    const count = Math.min(MAX_DESKS, desks?.count ?? 0)
    if (!dArr || count <= 0) {
      geometry.setDrawRange(0, 0)
      return
    }

    const posAttr = geometry.getAttribute('position') as Float32BufferAttribute
    const colAttr = geometry.getAttribute('color') as Float32BufferAttribute
    const out = posAttr.array as Float32Array
    const colors = colAttr.array as Float32Array
    let v = 0

    const pushSeg = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      cr: number,
      cg: number,
      cb: number,
    ) => {
      out[v] = x0
      out[v + 1] = y0
      out[v + 2] = z0
      out[v + 3] = x1
      out[v + 4] = y1
      out[v + 5] = z1
      colors[v] = cr
      colors[v + 1] = cg
      colors[v + 2] = cb
      colors[v + 3] = cr
      colors[v + 4] = cg
      colors[v + 5] = cb
      v += 6
    }

    const ringRadius = 0.72 + 0.16 * progress
    for (let i = 0; i < count; i += 1) {
      const base = i * 16
      const dx = dArr[base + 12] ?? 0
      const dy = dArr[base + 13] ?? 0
      const dz = dArr[base + 14] ?? 0
      const zx = dArr[base + 8] ?? 0
      const zz = dArr[base + 10] ?? 1
      const standX = dx - zx * 0.20
      const standZ = dz - zz * 0.20
      const liftY = mArr ? (mArr[base + 13] ?? dy) : dy + 0.36 * progress

      const mr = colArr ? (colArr[i * 3] ?? 0.4) : 0.4
      const mg = colArr ? (colArr[i * 3 + 1] ?? 0.4) : 0.4
      const mb = colArr ? (colArr[i * 3 + 2] ?? 0.4) : 0.4
      const isAlarm = mr > 0.65 && mr > mg * 1.4
      const isOnline = !isAlarm && mg > mr * 1.25 && mg > 0.12

      const cr = isAlarm ? 1.0 : isOnline ? 0.24 : mb > mg ? 0.32 : 0.52
      const cg = isAlarm ? 0.32 : isOnline ? 0.78 : mb > mg ? 0.64 : 0.58
      const cb = isAlarm ? 0.28 : isOnline ? 0.62 : mb > mg ? 0.88 : 0.65

      // 1. 桌面支架 → 悬浮显示器（告警席延伸至悬浮圆标层）
      const topY = dy + (isAlarm ? 1.48 : 0.96) + Math.max(0, liftY - dy)
      pushSeg(standX, dy + 0.77, standZ, standX, topY, standZ, cr, cg, cb)

      // 2. 座椅休息落点 → 后退后的五爪底座地面导引线
      const cx = cArr ? (cArr[base + 12] ?? dx) : dx
      const cz = cArr ? (cArr[base + 14] ?? dz) : dz
      pushSeg(dx + zx * 0.62, dy + 0.05, dz + zz * 0.62, cx + zx * 0.62, dy + 0.05, cz + zz * 0.62, cr, cg, cb)

      // 3. 告警工位：绘出八角珊瑚红地面定位靶环，一眼锁定故障桌位
      if (isAlarm) {
        const ry = dy + 0.045
        for (let s = 0; s < RING_SEGMENTS; s += 1) {
          const [u0, w0] = UNIT_OCTAGON[s]!
          const [u1, w1] = UNIT_OCTAGON[(s + 1) % RING_SEGMENTS]!
          pushSeg(
            dx + u0 * ringRadius,
            ry,
            dz + w0 * ringRadius,
            dx + u1 * ringRadius,
            ry,
            dz + w1 * ringRadius,
            1.0,
            0.34,
            0.28,
          )
        }
      }
    }

    posAttr.needsUpdate = true
    colAttr.needsUpdate = true
    geometry.setDrawRange(0, v / 3)
    material.opacity = Math.min(0.72, progress * 0.72)
  })

  return (
    <lineSegments
      ref={lineRef}
      name="WorkstationExplodeStems"
      geometry={geometry}
      material={material}
      visible={false}
      frustumCulled={false}
      onUpdate={(node) => {
        node.raycast = EMPTY_RAYCAST
      }}
    />
  )
}
