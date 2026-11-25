import { BoxGeometry, Color, Float32BufferAttribute, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  deskChairGeometry,
  deskGeometry,
  monitorGeometry,
  MONITOR_SCREEN_LOCAL,
  MONITOR_SCREEN_SIZE,
  MONITOR_SCREEN_TILT,
} from '../scene/stage/geometry'
import { chairMaterial, deskMaterial, slabMaterial } from '../scene/stage/materials'

function tint(geometry: BufferGeometry, color: string | ((y: number) => string)) {
  const position = geometry.getAttribute('position')
  const linear = new Color()
  const colors = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    linear.set(typeof color === 'string' ? color : color(position.getY(i)))
    linear.toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function mergeParts(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  if (!geometry) throw new Error('无法合并工位家具几何')
  return geometry
}

function makeFurniture() {
  // Reuse the workstation dimensions and batch the matte hardware into the opaque desk draw.
  const desk = mergeParts([
    tint(deskGeometry.clone(), (y) => y > 0.722 ? '#bd9d75' : '#596477'),
    tint(new BoxGeometry(0.045, 0.16, 0.045).translate(0, 0.8475, -0.20), '#46505e'),
    tint(new BoxGeometry(0.19, 0.014, 0.11).translate(0, 0.7745, -0.20), '#46505e'),
    tint(new BoxGeometry(0.44, 0.023, 0.14).translate(0, 0.779, 0.09), '#48505b'),
  ])
  const chair = mergeParts([
    tint(deskChairGeometry.clone(), '#394a5b'),
    tint(new BoxGeometry(0.065, 0.35, 0.065).translate(0, 0.25, 0.62), '#515764'),
    tint(new BoxGeometry(0.44, 0.075, 0.075).translate(0, 0.038, 0.62), '#515764'),
    tint(new BoxGeometry(0.075, 0.075, 0.43).translate(0, 0.038, 0.62), '#515764'),
  ])
  // Keep the screen's exact size, angle and status material. Only the body responds to lighting.
  const { w, h, d } = MONITOR_SCREEN_SIZE
  const { x, y, z } = MONITOR_SCREEN_LOCAL
  const monitor = new BoxGeometry(w, h, d).rotateX(MONITOR_SCREEN_TILT).translate(x, y, z)
  const deskFinish = deskMaterial.clone()
  deskFinish.name = 'F12DeskFinish'
  deskFinish.color.set('white')
  deskFinish.vertexColors = true
  deskFinish.roughness = 0.55
  const chairFinish = chairMaterial.clone()
  chairFinish.name = 'F12ChairFinish'
  chairFinish.color.set('white')
  chairFinish.vertexColors = true
  chairFinish.roughness = 0.87
  const floor = slabMaterial.clone()
  floor.color.set('#b5b4ae')
  return { desk, chair, monitor, deskFinish, chairFinish, floor }
}

let furniture: ReturnType<typeof makeFurniture> | undefined

export function workspaceFinish(floorId: string) {
  if (floorId !== 'F12') return undefined
  return furniture ??= makeFurniture()
}

export function workspaceMonitor(floorId: string) {
  return workspaceFinish(floorId)?.monitor ?? monitorGeometry
}
