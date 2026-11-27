import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TOWER_ROOF_M } from '../../data/levels'
import { explodeOffset, readExplodeMotion } from '../explode'
import { podiumArcadeGlassOutline } from '../podiumArcadePlan'
import { roadRibbons } from '../siteGeometry'
import { isRoofHidden } from '../stage/cut'
import { useTwinStore } from '../../store/store'

const EMPTY_RAYCAST = () => {}

export interface ContextBlockSpec {
  x: number
  z: number
  w: number
  d: number
  h: number
  rotY: number
  tone: string
}

/**
 * 滨江高新科技园周边远景城市体块（对照实拍 08/09/10/11/12 的背景楼群）。
 * 半径严格控制在 290m ~ 540m，避开所有固定机位（overview/photo1/p2f000~003/east）视线通道，
 * 整圈合并为单个 BufferGeometry（仅 1 次 Draw Call），自然融进 FogExp2 空气透视。
 */
export const URBAN_CONTEXT_BLOCKS: ReadonlyArray<ContextBlockSpec> = [
  // 北侧与西北科技园高层群（overview / photo1 远景天际线核心背景）
  { x: -165, z: -265, w: 42, d: 28, h: 86, rotY: 0.08, tone: '#8fa5bc' },
  { x: -95, z: -310, w: 48, d: 30, h: 118, rotY: 0, tone: '#849bb3' },
  { x: -22, z: -290, w: 38, d: 26, h: 74, rotY: -0.05, tone: '#96abc0' },
  { x: 58, z: -325, w: 52, d: 32, h: 132, rotY: 0.04, tone: '#7f97b0' },
  { x: 142, z: -285, w: 44, d: 28, h: 92, rotY: 0, tone: '#8ca2b9' },
  { x: 225, z: -260, w: 46, d: 30, h: 68, rotY: 0.12, tone: '#95a9be' },
  { x: -245, z: -220, w: 40, d: 32, h: 64, rotY: 0.15, tone: '#93a7bc' },
  // 北侧二线远景高塔（制造天际线进深层次）
  { x: -140, z: -430, w: 54, d: 36, h: 156, rotY: 0, tone: '#899fb6' },
  { x: 15, z: -455, w: 58, d: 38, h: 168, rotY: 0.06, tone: '#839ab2' },
  { x: 185, z: -420, w: 50, d: 34, h: 142, rotY: -0.08, tone: '#8ba1b7' },
  // 东侧产业园中高层群（p2f003 / 西侧鸟瞰远景，避开 p2f001 [260,48,-120] 机位）
  { x: 385, z: -135, w: 38, d: 54, h: 78, rotY: 0, tone: '#8fa4bb' },
  { x: 375, z: -20, w: 42, d: 48, h: 105, rotY: 0.05, tone: '#859cb4' },
  { x: 365, z: 85, w: 44, d: 52, h: 66, rotY: 0, tone: '#94a8bd' },
  { x: 345, z: 195, w: 40, d: 44, h: 84, rotY: -0.1, tone: '#8ca1b8' },
  { x: 465, z: 30, w: 52, d: 56, h: 135, rotY: 0, tone: '#879eb5' },
  // 西侧与西北园区中高层群（east / overview 右侧背景）
  { x: -310, z: -115, w: 40, d: 50, h: 94, rotY: 0, tone: '#8ba0b7' },
  { x: -335, z: -15, w: 44, d: 46, h: 72, rotY: 0.06, tone: '#94a8bd' },
  { x: -325, z: 82, w: 38, d: 48, h: 58, rotY: -0.08, tone: '#98acc0' },
  { x: -420, z: -55, w: 52, d: 48, h: 128, rotY: 0, tone: '#869db4' },
  // 南侧远端街区低矮裙房与远塔（避开 z∈[150,285], x∈[-220,240] 相机机位区）
  { x: -285, z: 295, w: 46, d: 36, h: 62, rotY: 0.1, tone: '#93a7bc' },
  { x: 285, z: 290, w: 48, d: 38, h: 74, rotY: -0.08, tone: '#8ea3ba' },
  { x: -95, z: 395, w: 50, d: 36, h: 96, rotY: 0, tone: '#8ca1b8' },
  { x: 115, z: 405, w: 52, d: 38, h: 112, rotY: 0.05, tone: '#879db5' },
]

export function buildUrbanHorizonGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const c = new Color()
  for (const spec of URBAN_CONTEXT_BLOCKS) {
    // 主塔体 + 浅阶梯裙座
    const tower = new BoxGeometry(spec.w, spec.h, spec.d)
    tower.rotateY(spec.rotY)
    tower.translate(spec.x, spec.h / 2, spec.z)
    const podiumH = Math.min(18, spec.h * 0.24)
    const podium = new BoxGeometry(spec.w * 1.28, podiumH, spec.d * 1.24)
    podium.rotateY(spec.rotY)
    podium.translate(spec.x, podiumH / 2, spec.z)

    for (const raw of [tower, podium]) {
      const geom = raw.index ? raw.toNonIndexed() : raw
      if (geom !== raw) raw.dispose()
      if (geom.getAttribute('uv')) geom.deleteAttribute('uv')
      const pos = geom.getAttribute('position')
      const colors = new Float32Array(pos.count * 3)
      c.set(raw === podium ? '#9aaab9' : spec.tone)
      for (let i = 0; i < pos.count; i += 1) {
        const yRatio = Math.max(0, Math.min(1, pos.getY(i) / Math.max(spec.h, 1)))
        const shade = 0.84 + yRatio * 0.22
        colors[i * 3] = c.r * shade
        colors[i * 3 + 1] = c.g * shade
        colors[i * 3 + 2] = c.b * shade
      }
      geom.setAttribute('color', new Float32BufferAttribute(colors, 3))
      parts.push(geom)
    }
  }
  const merged = mergeGeometries(parts, false)
  parts.forEach((p) => p.dispose())
  if (!merged) throw new Error('远景天际线几何为空')
  merged.computeBoundingSphere()
  return merged
}

function tintedPart(geometry: BufferGeometry, hex: string): BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry
  if (nonIndexed !== geometry) geometry.dispose()
  if (nonIndexed.getAttribute('uv')) nonIndexed.deleteAttribute('uv')
  const pos = nonIndexed.getAttribute('position')
  const c = new Color(hex)
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i += 1) {
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  nonIndexed.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return nonIndexed
}

/**
 * 实拍 08/11/16：园区周边市政道路的双黄中心线、车道白色虚线、路口停止线与花岗岩路缘石。
 * 整组收进 1 个静态顶点色 BufferGeometry（仅 1 次 Draw Call）。
 */
export function buildStreetMarkingsGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const ribbons = roadRibbons()
  const yMark = 0.138

  for (const ribbon of ribbons) {
    const dx = ribbon.b[0] - ribbon.a[0]
    const dz = ribbon.b[1] - ribbon.a[1]
    const len = Math.hypot(dx, dz)
    if (len < 8) continue
    const ux = dx / len
    const uz = dz / len
    const nx = -uz
    const nz = ux
    const yaw = -Math.atan2(dz, dx)

    // 两侧花岗岩路缘石（kerb）
    for (const side of [-1, 1]) {
      const curb = new BoxGeometry(len, 0.11, 0.22)
      curb.rotateY(yaw)
      curb.translate(
        (ribbon.a[0] + ribbon.b[0]) / 2 + nx * side * (ribbon.halfWidth + 0.11),
        0.135,
        (ribbon.a[1] + ribbon.b[1]) / 2 + nz * side * (ribbon.halfWidth + 0.11),
      )
      parts.push(tintedPart(curb, '#bcc8d2'))
    }

    // 中央双黄分隔实线（留出两端交叉口 14m）
    const lineLen = Math.max(0, len - 28)
    if (lineLen > 12 && ribbon.halfWidth >= 6.5) {
      for (const offset of [-0.14, 0.14]) {
        const yellow = new BoxGeometry(lineLen, 0.014, 0.12)
        yellow.rotateY(yaw)
        yellow.translate(
          (ribbon.a[0] + ribbon.b[0]) / 2 + nx * offset,
          yMark,
          (ribbon.a[1] + ribbon.b[1]) / 2 + nz * offset,
        )
        parts.push(tintedPart(yellow, '#dfae38'))
      }
    }

    // 双向分道白色虚线（3.6m 实 + 5.4m 空 = 9m 周期）
    const laneOffset = ribbon.halfWidth >= 9 ? [3.5, 6.8] : ribbon.halfWidth >= 6.5 ? [3.8] : []
    for (const side of [-1, 1]) {
      for (const off of laneOffset) {
        for (let s = 16; s < len - 18; s += 9.0) {
          const dash = new BoxGeometry(3.6, 0.014, 0.13)
          dash.rotateY(yaw)
          dash.translate(
            ribbon.a[0] + ux * s + nx * side * off,
            yMark,
            ribbon.a[1] + uz * s + nz * side * off,
          )
          parts.push(tintedPart(dash, '#e6e8ec'))
        }
      }
    }
  }

  const merged = mergeGeometries(parts, false)
  parts.forEach((p) => p.dispose())
  if (!merged) throw new Error('道路标线几何为空')
  merged.computeBoundingSphere()
  return merged
}

/**
 * 实拍 09/10：22F 塔楼女儿墙格栅围挡内部的屋面设备机房、冷却机组百叶箱与检修步道（随屋面同步爆炸）。
 */
export function buildTowerRoofMechanicalGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => {
    const b = new BoxGeometry(w, h, d)
    b.translate(x, y, z)
    parts.push(tintedPart(b, hex))
  }
  // 东翼冷却塔百叶围挡与顶盖（避开 x ∈ [-21.68, -15.68] 竖缝）
  addBox(14.5, 0.24, 9.2, 12.5, 0.12, -2.5, '#c4cbd3')
  addBox(13.2, 2.45, 7.8, 12.5, 1.46, -2.5, '#7e8997')
  addBox(13.6, 0.18, 8.2, 12.5, 2.78, -2.5, '#dfe4ea')
  for (const fx of [8.6, 12.5, 16.4]) {
    addBox(2.6, 0.28, 2.6, fx, 2.98, -2.5, '#525d6b')
  }
  // 中央电梯机房与擦窗机轨道基座
  addBox(11.6, 2.65, 6.8, -4.5, 1.35, -3.2, '#cfd6de')
  addBox(12.0, 0.20, 7.2, -4.5, 2.76, -3.2, '#e8edf2')
  // 西翼辅助新风机组（x < -23）
  addBox(5.2, 1.85, 8.6, -26.2, 0.95, 6.2, '#86919f')
  addBox(5.5, 0.16, 8.9, -26.2, 1.94, 6.2, '#dfe4ea')

  const merged = mergeGeometries(parts, false)
  parts.forEach((p) => p.dispose())
  if (!merged) throw new Error('塔楼屋面设备几何为空')
  merged.computeBoundingSphere()
  return merged
}

/**
 * 实拍 10（黄昏/蓝调时刻）：裙房底层弧形玻璃长廊内部的 3200K 暖色洗墙光带（仅夜间可见，触发柔和泛光）。
 */
export function buildNightArcadeGlowGeometry(): BufferGeometry {
  const arc = podiumArcadeGlassOutline()
  const parts: BufferGeometry[] = []
  for (let i = 0; i < arc.length - 1; i += 2) {
    const a = arc[i]!
    const b = arc[i + 1]!
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.4) continue
    const strip = new BoxGeometry(len * 0.88, 0.22, 0.32)
    strip.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0]))
    strip.translate((a[0] + b[0]) / 2, 4.55, (a[1] + b[1]) / 2 - 0.55)
    parts.push(strip)
  }
  const merged = mergeGeometries(parts, false)
  parts.forEach((p) => p.dispose())
  if (!merged) return new BoxGeometry(0.1, 0.1, 0.1)
  merged.computeBoundingSphere()
  return merged
}

function createUrbanHorizonMaterial(): MeshStandardMaterial {
  const uNight = { value: 0 }
  const mat = new MeshStandardMaterial({
    name: '远景园区天际线',
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.28,
    envMapIntensity: 0.45,
  })
  mat.userData.uNight = uNight
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUrbanNight = uNight
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUrbanWorld;\nvarying vec3 vUrbanNrm;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vUrbanWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vUrbanNrm = normalize(mat3(modelMatrix) * normal);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uUrbanNight;\nvarying vec3 vUrbanWorld;\nvarying vec3 vUrbanNrm;',
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
         float sideMask = step(abs(vUrbanNrm.y), 0.5);
         vec2 wuv = (abs(vUrbanNrm.x) >= abs(vUrbanNrm.z)) ? vUrbanWorld.zy : vUrbanWorld.xy;
         float bandY = fract(wuv.y / 4.2);
         float spandrel = (1.0 - smoothstep(0.14, 0.24, bandY)) * sideMask;
         if (uUrbanNight < 0.5) {
           gl_FragColor.rgb *= (1.0 - spandrel * 0.14);
         } else {
           vec2 cell = floor((wuv + vec2(0.03)) / vec2(3.6, 4.2));
           float seed = fract(sin(dot(cell, vec2(19.17, 73.41))) * 41253.7);
           float win = step(0.76, seed) * step(0.26, bandY) * step(bandY, 0.86) * sideMask * step(6.0, vUrbanWorld.y);
           vec3 warm = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.84, 0.58), step(0.88, seed));
           gl_FragColor.rgb = gl_FragColor.rgb * 0.24 + warm * win * 0.42;
         }`,
      )
  }
  mat.customProgramCacheKey = () => 'twin-urban-horizon-v1'
  return mat
}

export function UrbanHorizon() {
  const invalidate = useThree((state) => state.invalidate)
  const view = useTwinStore((state) => state.view)
  const selectedFloor = useTwinStore((state) => state.selectedFloor)
  const presentation = useTwinStore((state) => state.presentation)
  const night = useTwinStore((state) => state.dayNight === 'night')
  const roofHidden = useTwinStore((state) => isRoofHidden(state.view, state.selectedFloor))
  const geometry = useMemo(() => buildUrbanHorizonGeometry(), [])
  const markingsGeometry = useMemo(() => buildStreetMarkingsGeometry(), [])
  const roofMechGeometry = useMemo(() => buildTowerRoofMechanicalGeometry(), [])
  const arcadeGlowGeometry = useMemo(() => buildNightArcadeGlowGeometry(), [])
  const material = useMemo(() => createUrbanHorizonMaterial(), [])
  const markingsMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        name: '园区道路标线与路缘石',
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.02,
      }),
    [],
  )
  const roofMechMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        name: '塔楼屋面机组',
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.24,
      }),
    [],
  )
  const arcadeGlowMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        name: '弧廊夜间暖光灯槽',
        color: new Color(1.45, 1.08, 0.68),
        toneMapped: true,
      }),
    [],
  )
  const roofRef = useRef<Mesh>(null)

  useEffect(() => {
    return () => {
      geometry.dispose()
      markingsGeometry.dispose()
      roofMechGeometry.dispose()
      arcadeGlowGeometry.dispose()
      material.dispose()
      markingsMaterial.dispose()
      roofMechMaterial.dispose()
      arcadeGlowMaterial.dispose()
    }
  }, [arcadeGlowGeometry, arcadeGlowMaterial, geometry, markingsGeometry, markingsMaterial, material, roofMechGeometry, roofMechMaterial])

  useLayoutEffect(() => {
    const uNight = material.userData.uNight as { value: number }
    uNight.value = night ? 1 : 0
    material.color.set(night ? '#1c2c42' : '#ffffff')
    markingsMaterial.color.set(night ? '#6e7682' : '#ffffff')
    roofMechMaterial.color.set(night ? '#7b8796' : '#ffffff')
    material.needsUpdate = true
    markingsMaterial.needsUpdate = true
    roofMechMaterial.needsUpdate = true
    invalidate()
  }, [invalidate, markingsMaterial, material, night, roofMechMaterial])

  useFrame(() => {
    const roof = roofRef.current
    if (!roof) return
    const progress = view === 'building' ? (window.__twinExplode?.progress ?? readExplodeMotion().progress) : 0
    roof.position.y = TOWER_ROOF_M + explodeOffset(22, progress)
  })

  const openBasement = view === 'floor' && selectedFloor === 'B1'
  const showHorizon = view === 'building' && presentation === 'lit'
  const showStreet = !openBasement && presentation === 'lit'
  const showRoofMech = !roofHidden && presentation === 'lit'
  const showNightGlow = showStreet && night

  return (
    <group name="CampusContextRealism">
      <mesh
        name="UrbanHorizon"
        geometry={geometry}
        material={material}
        visible={showHorizon}
        frustumCulled={false}
        castShadow={false}
        receiveShadow={false}
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <mesh
        name="CampusStreetMarkings"
        geometry={markingsGeometry}
        material={markingsMaterial}
        visible={showStreet}
        frustumCulled={false}
        castShadow={false}
        receiveShadow
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <mesh
        ref={roofRef}
        name="TowerRoofMechanical"
        geometry={roofMechGeometry}
        material={roofMechMaterial}
        position={[0, TOWER_ROOF_M, 0]}
        visible={showRoofMech}
        frustumCulled={false}
        castShadow
        receiveShadow
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
      <mesh
        name="PodiumNightArcadeGlow"
        geometry={arcadeGlowGeometry}
        material={arcadeGlowMaterial}
        visible={showNightGlow}
        frustumCulled={false}
        onUpdate={(mesh) => {
          mesh.raycast = EMPTY_RAYCAST
        }}
      />
    </group>
  )
}

export default UrbanHorizon
