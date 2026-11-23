import { MeshStandardMaterial } from 'three'

export * from './podiumArcadePlan'

/** 弧廊柱专用浅石材，不改共享 stoneMaterial。 */
export const podiumArcadeColumnMaterial = new MeshStandardMaterial({
  name: '裙房弧廊柱',
  color: '#c8c3ba',
  roughness: 0.78,
  metalness: 0.04,
  envMapIntensity: 0.18,
})
