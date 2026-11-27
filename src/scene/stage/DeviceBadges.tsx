import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { blinkLive, subscribeBlink } from '../../frustum/blinkGate'
import { discreteAlarmLit, retainFrameChannel } from '../frameSchedule'
import { useTwinStore } from '../../store/store'
import { HiddenLayer, useLayerShown } from '../layerGate'
import {
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
} from 'three'
import type { Device } from '../../types'
import { BADGE_SIZE, BADGE_Y, deviceBadges, STATUS_GLYPH } from './badges'

const scratch = new Matrix4()
const ZERO_DELTA = { x: 0, y: 0, z: 0 }

function badgePoseKey(): string {
  if (typeof window === 'undefined') return '0'
  const station = window.__twinStationExplode
  const floor = window.__twinExplode
  const frame = window.__twinStationFrame
  const hooked = typeof window.__twinBadgeExplodeDelta === 'function' ? 1 : 0
  return `${hooked}|${station?.progress ?? 0}|${floor?.progress ?? 0}|${frame?.axis ?? ''}|${frame?.keys.length ?? 0}|${frame?.radial ? 1 : 0}`
}

function badgeDelta(floorId: string, x: number, z: number) {
  if (typeof window === 'undefined') return ZERO_DELTA
  return window.__twinBadgeExplodeDelta?.(floorId, x, z, false) ?? ZERO_DELTA
}

/**
 * 一批 setMatrixAt，循环外只打一次 needsUpdate。
 * 位移来自工位分包安装的读数：badgeExplodeOffset / readExplodeMotion / readStationExplodeMotion。
 * 图层关掉时组件不挂，这里不改可见性。
 */
function writeDeviceBadgeMatrices(
  mesh: InstancedMesh,
  badges: ReturnType<typeof deviceBadges>,
  geometry: PlaneGeometry,
  floorId: string,
) {
  const attribute = geometry.getAttribute('aStatus') as InstancedBufferAttribute
  const hook = typeof window !== 'undefined' && typeof window.__twinBadgeExplodeDelta === 'function'
  mesh.userData.badgePoseOwned = hook
  mesh.userData.badgeFloorId = floorId
  mesh.userData.badgeRests = badges.map((badge) => ({ x: badge.x, y: BADGE_Y, z: badge.z }))
  badges.forEach((badge, index) => {
    const delta = badgeDelta(floorId, badge.x, badge.z)
    scratch.makeTranslation(badge.x + delta.x, BADGE_Y + delta.y, badge.z + delta.z)
    mesh.setMatrixAt(index, scratch)
    attribute.setX(index, STATUS_GLYPH[badge.status].index)
  })
  mesh.count = badges.length
  mesh.instanceMatrix.needsUpdate = true
  attribute.needsUpdate = true
  mesh.computeBoundingSphere()
}

const vertexShader = /* glsl */ `
attribute float aStatus;
uniform float uTime;
uniform float uDiscrete;
varying vec2 vUv;
varying float vStatus;

void main() {
  vUv = uv;
  vStatus = aStatus;
  bool isAlarm = abs(aStatus - 2.0) < 0.5;
  float baseScale = isAlarm ? 1.38 : 0.76;
  float pulse = isAlarm
    ? (uDiscrete > 0.5 ? (uTime > 0.5 ? 1.14 : 1.0) : 1.0 + 0.12 * sin(uTime * 3.2))
    : 1.0;
  vec4 worldCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 mvPosition = viewMatrix * worldCenter;
  mvPosition.xy += position.xy * (baseScale * pulse);
  gl_Position = projectionMatrix * mvPosition;
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uTime;
uniform float uDiscrete;
varying vec2 vUv;
varying float vStatus;

void main() {
  float u = (vUv.x + vStatus) / 4.0;
  vec4 tex = texture2D(uAtlas, vec2(u, vUv.y));
  if (tex.a < 0.45) discard;
  float glow = abs(vStatus - 2.0) < 0.5
    ? (uDiscrete > 0.5 ? (uTime > 0.5 ? 1.0 : 0.12) : 0.78 + 0.22 * sin(uTime * 3.0))
    : 1.0;
  gl_FragColor = linearToOutputTexel(vec4(tex.rgb * glow, 1.0));
}
`

function createBadgeAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const context = canvas.getContext('2d')
  if (!context) throw new Error('圆标图集创建失败')
  const colors = ['#29d17d', '#4c8dff', '#ff4d4f', '#94a0b0']
  colors.forEach((color, index) => {
    context.save()
    context.translate(index * 128, 0)
    // 深曜石玻璃拟态微胶囊底盘 + 金属细边环（告别大色块贴纸廉价感）
    context.beginPath()
    context.arc(64, 64, 54, 0, Math.PI * 2)
    context.fillStyle = index === 2 ? 'rgba(42, 14, 18, 0.94)' : 'rgba(15, 23, 36, 0.90)'
    context.fill()
    context.lineWidth = index === 2 ? 5 : 3
    context.strokeStyle = index === 2 ? '#ff6b6b' : 'rgba(196, 212, 230, 0.48)'
    context.stroke()

    context.fillStyle = color
    context.strokeStyle = color
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.lineWidth = 8
    if (index === 0) {
      // 在线：精密双环翠绿点
      context.beginPath()
      context.arc(64, 64, 24, 0, Math.PI * 2)
      context.lineWidth = 5
      context.stroke()
      context.beginPath()
      context.arc(64, 64, 11, 0, Math.PI * 2)
      context.fill()
    } else if (index === 1) {
      // 空闲：圆角科技蓝方标
      context.beginPath()
      context.roundRect(42, 42, 44, 44, 8)
      context.lineWidth = 6
      context.stroke()
      context.fillRect(54, 54, 20, 20)
    } else if (index === 2) {
      // 告警：高对比珊瑚红三角警示标 + 感叹芯
      context.beginPath()
      context.moveTo(64, 30)
      context.lineTo(94, 84)
      context.lineTo(34, 84)
      context.closePath()
      context.fill()
      context.fillStyle = '#ffffff'
      context.fillRect(61, 49, 6, 17)
      context.fillRect(61, 71, 6, 6)
    } else {
      // 离线：哑光银灰精密叉标
      context.beginPath()
      context.moveTo(46, 46)
      context.lineTo(82, 82)
      context.moveTo(82, 46)
      context.lineTo(46, 82)
      context.lineWidth = 7
      context.stroke()
    }
    context.restore()
  })
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function DeviceBadgesLive({ floorId, devices }: { floorId: string; devices: Device[] }) {
  const badges = useMemo(() => deviceBadges(floorId, devices), [devices, floorId])
  const meshRef = useRef<InstancedMesh>(null)
  const poseKey = useRef('')
  const time = useRef({ value: 0 })
  const discrete = useRef({ value: 0 })
  const hasAlarm = badges.some((badge) => badge.status === 'alarm')
  // T076：视锥外松开告警续帧。标志没开时 blinkLive 恒为真，跟原来一样占着 alarm。
  useEffect(() => {
    if (!hasAlarm) return
    let release: (() => void) | undefined
    const sync = () => {
      if (blinkLive('alarm')) {
        release ??= retainFrameChannel('alarm')
        return
      }
      release?.()
      release = undefined
    }
    sync()
    const stop = subscribeBlink(sync)
    return () => {
      stop()
      release?.()
    }
  }, [hasAlarm])
  const resources = useMemo(() => {
    const texture = createBadgeAtlas()
    const geometry = new PlaneGeometry(BADGE_SIZE, BADGE_SIZE)
    geometry.setAttribute('aStatus', new InstancedBufferAttribute(new Float32Array(Math.max(badges.length, 1)), 1))
    const material = new ShaderMaterial({
      uniforms: {
        uAtlas: { value: texture },
        uTime: time.current,
        uDiscrete: discrete.current,
      },
      vertexShader,
      fragmentShader,
      transparent: false,
      depthWrite: true,
      toneMapped: false,
    })
    return { texture, geometry, material }
  }, [badges.length])

  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!mesh || badges.length === 0) return
    writeDeviceBadgeMatrices(mesh, badges, resources.geometry, floorId)
    poseKey.current = badgePoseKey()
  }, [badges, floorId, resources.geometry])

  useEffect(() => {
    const { texture, geometry, material } = resources
    return () => {
      texture.dispose()
      geometry.dispose()
      material.dispose()
    }
  }, [resources])

  useFrame(({ clock }) => {
    const mesh = meshRef.current
    const hook = typeof window !== 'undefined' && typeof window.__twinBadgeExplodeDelta === 'function'
    if (mesh && hook && badges.length > 0) {
      mesh.userData.badgePoseOwned = true
      // 动画中由工位分包写这一批，避免同一帧 needsUpdate 两次。落定或晚挂时在这里补上。
      const driveWriting = window.__twinStationExplode?.animating === true
      if (!driveWriting) {
        const key = badgePoseKey()
        if (key !== poseKey.current) {
          writeDeviceBadgeMatrices(mesh, badges, resources.geometry, floorId)
          poseKey.current = key
        }
      }
    }
    if (!blinkLive('alarm')) return
    const quality = useTwinStore.getState().quality
    if (quality === 'perf') {
      discrete.current.value = 1
      time.current.value = discreteAlarmLit(clock.elapsedTime) ? 1 : 0
      return
    }
    discrete.current.value = 0
    time.current.value = clock.elapsedTime
  })

  if (badges.length === 0) return null
  return (
    <instancedMesh
      ref={meshRef}
      name="DeviceBadges"
      args={[resources.geometry, resources.material, badges.length]}
      frustumCulled={false}
      castShadow={false}
      receiveShadow={false}
    />
  )
}

export function DeviceBadges({ floorId, devices }: { floorId: string; devices: Device[] }) {
  const on = useLayerShown('badges')
  if (!on) return <HiddenLayer />
  return <DeviceBadgesLive floorId={floorId} devices={devices} />
}
