import { Color, DoubleSide, FrontSide, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, type Material } from 'three'
import { towerRow } from '../data/levels'
import { TOWER_SEAM_BACK_Z, TOWER_SEAM_EAST_X, TOWER_SEAM_SOUTH_Z, TOWER_SEAM_WEST_X } from './shell/rings'

export type SurfaceMode = 'day' | 'night' | 'model'

const GRID_KEY = 'twin-curtain-v4'
const GRILLE_KEY = 'twin-grille-v1'
const towerRegularStorey = towerRow('F10')

function injectPositionVarying(shader: { vertexShader: string; fragmentShader: string }, fragmentHeader = '') {
  // The local elevation follows the glass panel through an exploded-floor transform.
  shader.vertexShader = shader.vertexShader.replace(
    '#include <project_vertex>',
    `#include <project_vertex>
     vTwinPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
     vTwinSurface = vec4(normalize(mat3(modelMatrix) * normal), transformed.y);`,
  )
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    '#include <common>\nvarying vec3 vTwinPos;\nvarying vec4 vTwinSurface;',
  )
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>\nvarying vec3 vTwinPos;\nvarying vec4 vTwinSurface;\n${fragmentHeader}`,
  )
}

function facadeUv(): string {
  return `
    vec3 nrm = normalize(vTwinSurface.xyz);
    float ax = abs(nrm.x);
    float ay = abs(nrm.y);
    float az = abs(nrm.z);
    vec2 guv = (ay >= ax && ay >= az) ? vTwinPos.xz : (ax >= az ? vTwinPos.zy : vTwinPos.xy);
  `
}

/** T135：程序化格线周期 1.4 m，与塔楼铝翅对齐；4.2 m 层高正好 3 格。原 1.55 m。 */
export function createCurtainMaterial(): MeshPhysicalMaterial {
  const grid = new Color('#3d5870')
  const strength = { value: 0.78 }
  const daylight = { value: 1 }
  const material = new MeshPhysicalMaterial({
    color: '#4a4e52',
    metalness: 0.8,
    roughness: 0.06,
    envMapIntensity: 1.75,
    side: FrontSide,
  })
  material.userData.grid = grid
  material.userData.strength = strength
  material.userData.daylight = daylight
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrid = { value: grid }
    shader.uniforms.uLine = strength
    shader.uniforms.uDayGlass = daylight
    injectPositionVarying(shader, 'uniform vec3 uGrid;\nuniform float uLine;\nuniform float uDayGlass;')
    // The regular upper tower's coated strip sits at the slab edge, using the same elevations as the shell.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
       ${facadeUv()}
       vec2 fr = fract(guv / 1.4);
       vec2 edge = min(fr, 1.0 - fr);
       vec2 aa = max(fwidth(guv / 1.4), vec2(0.002));
       vec2 gasket = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa + 0.025, edge);
       float line = max(gasket.x, gasket.y * 0.25);
       if (uDayGlass > 0.5) {
         // Below the reflected skyline the glazing reads darker. Keep the local
         // HDR visible at grazing angles and break up the reflection pane by pane.
         vec3 ray = reflect(normalize(vTwinPos - cameraPosition), nrm);
         float sky = smoothstep(-0.12, 0.30, ray.y + (vTwinPos.y - 40.0) / 220.0);
         vec2 bay = floor(guv / vec2(1.4, 4.3));
         float pane = fract(sin(dot(bay, vec2(12.9898, 78.233))) * 43758.55);
         float variation = (pane - 0.5) * 0.21 * (1.0 - smoothstep(0.25, 1.0, aa.x));
         gl_FragColor.rgb *= (mix(vec3(0.25, 0.30, 0.34), vec3(0.87, 0.93, 0.99), sky) + variation);

         float storey = (vTwinSurface.w - ${towerRegularStorey.level_m.toFixed(3)}) / ${towerRegularStorey.storey_m.toFixed(3)};
         float storeyAA = max(fwidth(storey), 0.002);
         if (storey >= 0.0 && abs(vTwinPos.x) < 32.0 && abs(vTwinPos.z) < 24.0 && ay < 0.5) {
           float coated = 1.0 - smoothstep(0.23 - storeyAA, 0.23 + storeyAA, fract(storey));
           gl_FragColor.rgb *= 1.0 - coated * 0.28;
         }
       }
       gl_FragColor.rgb = mix(gl_FragColor.rgb, uGrid, line * uLine);
       // Glass inside the tower slot sees less sky the deeper it sits. Runs after the detail pass.
       if (uDayGlass > 0.5 && vTwinPos.x > ${(TOWER_SEAM_WEST_X - 0.2).toFixed(1)} && vTwinPos.x < ${(TOWER_SEAM_EAST_X + 0.2).toFixed(1)} && vTwinPos.z > ${(TOWER_SEAM_BACK_Z - 0.5).toFixed(1)} && vTwinPos.z < ${(TOWER_SEAM_SOUTH_Z - 0.1).toFixed(1)}) {
         gl_FragColor.rgb *= mix(0.42, 0.16, clamp((${TOWER_SEAM_SOUTH_Z.toFixed(1)} - vTwinPos.z) / 5.0, 0.0, 1.0));
       }`,
    )
  }
  material.customProgramCacheKey = () => GRID_KEY
  return material
}

export function createGrilleMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    color: '#3a424a',
    roughness: 0.36,
    metalness: 0.78,
    envMapIntensity: 0.7,
  })
  material.onBeforeCompile = (shader) => {
    injectPositionVarying(shader)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
       ${facadeUv()}
       vec2 cell = fract(guv / 0.78) - 0.5;
       if (length(cell) < 0.22) discard;`,
    )
  }
  material.customProgramCacheKey = () => GRILLE_KEY
  return material
}

export const curtainMaterial = createCurtainMaterial()
curtainMaterial.name = '幕墙'
export const grilleMaterial = createGrilleMaterial()
grilleMaterial.name = '格栅'
export const solidMaterial = new MeshStandardMaterial({ color: '#f4f5f7', roughness: 0.62, metalness: 0.05 })
export const jointMaterial = new MeshStandardMaterial({ color: '#fbfcfd', roughness: 0.5, metalness: 0.04 })
jointMaterial.name = '接缝'
export const revealMaterial = new MeshStandardMaterial({ color: '#5c6772', roughness: 0.72, metalness: 0.08 })
/** 悬挑底空内表面。软件渲染也要自己够暗，不能只靠实时阴影。 */
export const undercroftMaterial = new MeshStandardMaterial({
  name: '悬挑底空',
  color: '#1a1c20',
  roughness: 0.96,
  metalness: 0,
  envMapIntensity: 0.12,
  side: DoubleSide,
})
/** 选中层。728309f 在 ACES 下读数是 #f7eedd。不参与色调映射，AgX 不再改这个颜色。 */
export const highlightCurtainMaterial = new MeshBasicMaterial({
  color: '#f7eedd',
  toneMapped: false,
})
export const highlightJointMaterial = new MeshBasicMaterial({
  color: '#f7eedd',
  toneMapped: false,
})
export const finMaterial = new MeshStandardMaterial({
  name: '铝翅',
  color: '#c5cad3',
  roughness: 0.42,
  metalness: 0.48,
  envMapIntensity: 0.42,
})
/** 东立面单独调反射强度，沿用塔楼的玻璃分片和昼夜切换。 */
export const eastFacadeGlassMaterial = new MeshStandardMaterial({
  name: '东立面玻璃',
  color: '#7d93a8',
  roughness: 0.18,
  metalness: 0.62,
  envMapIntensity: 1.2,
})
eastFacadeGlassMaterial.onBeforeCompile = curtainMaterial.onBeforeCompile
eastFacadeGlassMaterial.customProgramCacheKey = curtainMaterial.customProgramCacheKey

/** 弧形檐口铝板带。只赋给裙房那条带，避免把实体墙一起刷白。 */
export const eaveMaterial = new MeshStandardMaterial({
  name: '檐口',
  color: '#e7eef1',
  roughness: 0.46,
  metalness: 0.28,
  envMapIntensity: 0.3,
})
/** 研发中心下层和可见石材基座。 */
export const baseMaterial = new MeshStandardMaterial({
  color: '#8f8c89',
  roughness: 0.86,
  metalness: 0.02,
  envMapIntensity: 0.2,
})
export const stoneMaterial = new MeshStandardMaterial({ color: '#d7d2c8', roughness: 0.86, metalness: 0 })
export const _s: { g?: import('three').BufferGeometry; b?: import('three').BufferGeometry; h: number; bh: number } = { h: 0, bh: 0 }
export const courtWallMaterial = new MeshStandardMaterial({
  color: '#c4bfb4',
  roughness: 0.9,
  metalness: 0,
  side: DoubleSide,
})
export const grassMaterial = new MeshStandardMaterial({
  name: '草地',
  color: '#5d6b38',
  roughness: 0.96,
  metalness: 0,
})
export const pavingMaterial = new MeshStandardMaterial({
  name: '铺装',
  color: '#c5d0d8',
  roughness: 0.88,
  metalness: 0,
  // The paving is already raised above the park. A slope bias here hides
  // the planted beds at oblique camera angles.
})
export const deckMaterial = new MeshStandardMaterial({ color: '#d9d5cc', roughness: 0.88, metalness: 0 })
export const roadMaterial = new MeshStandardMaterial({ color: '#2c2e3c', roughness: 0.94, metalness: 0.02 })
export const sidewalkMaterial = new MeshStandardMaterial({ color: '#b7c6d0', roughness: 0.88, metalness: 0 })
export const zebraMaterial = new MeshStandardMaterial({ color: '#f2f2f0', roughness: 0.7, metalness: 0 })
export const plinthMaterial = new MeshStandardMaterial({ color: '#8d8d8d', roughness: 0.8, metalness: 0 })

export function applySurfaceMode(mode: SurfaceMode) {
  const grid = curtainMaterial.userData.grid as Color
  const strength = curtainMaterial.userData.strength as { value: number }
  curtainMaterial.userData.daylight.value = mode === 'day' ? 1 : 0
  if (mode === 'model') {
    curtainMaterial.color.set('#f2f3f4')
    curtainMaterial.metalness = 0.02
    curtainMaterial.roughness = 0.8
    curtainMaterial.envMapIntensity = 0.04
    curtainMaterial.emissive.set('#000000')
    curtainMaterial.emissiveIntensity = 0
    grid.set('#3c444c')
    strength.value = 0.96
    grilleMaterial.color.set('#f5f5f5')
    grilleMaterial.metalness = 0.08
    grilleMaterial.roughness = 0.48
    grilleMaterial.envMapIntensity = 0.2
    solidMaterial.color.set('#f3f3f3')
    jointMaterial.color.set('#f7f7f7')
    jointMaterial.metalness = 0.04
    jointMaterial.roughness = 0.5
    jointMaterial.envMapIntensity = 0.08
    revealMaterial.color.set('#2a3138')
    finMaterial.color.set('#d5d8dc')
    finMaterial.metalness = 0.08
    finMaterial.roughness = 0.5
    finMaterial.envMapIntensity = 0.2
    eastFacadeGlassMaterial.color.set('#f2f3f4')
    eastFacadeGlassMaterial.metalness = 0.02
    eastFacadeGlassMaterial.roughness = 0.8
    eastFacadeGlassMaterial.envMapIntensity = 0.04
    eastFacadeGlassMaterial.emissive.set('#000000')
    eastFacadeGlassMaterial.emissiveIntensity = 0
    eaveMaterial.color.set('#f4f5f6')
    eaveMaterial.metalness = 0.04
    eaveMaterial.roughness = 0.55
    eaveMaterial.envMapIntensity = 0.08
    baseMaterial.color.set('#e4e4e4')
    baseMaterial.metalness = 0
    baseMaterial.roughness = 0.8
    baseMaterial.envMapIntensity = 0.08
    stoneMaterial.color.set('#e6e6e6')
    courtWallMaterial.color.set('#e6e6e6')
    deckMaterial.color.set('#dedede')
    grassMaterial.roughness = 0.96
    grassMaterial.envMapIntensity = 1
    pavingMaterial.roughness = 0.88
    pavingMaterial.envMapIntensity = 1
    roadMaterial.roughness = 0.94
    roadMaterial.envMapIntensity = 1
    sidewalkMaterial.roughness = 0.88
    sidewalkMaterial.envMapIntensity = 1
    zebraMaterial.roughness = 0.7
    zebraMaterial.envMapIntensity = 1
  } else if (mode === 'night') {
    curtainMaterial.color.set('#173a64')
    curtainMaterial.metalness = 0.48
    curtainMaterial.roughness = 0.24
    curtainMaterial.envMapIntensity = 0.62
    curtainMaterial.emissive.set('#1b4f88')
    curtainMaterial.emissiveIntensity = 0.52
    grid.set('#d7e7f6')
    strength.value = 0.5
    grilleMaterial.color.set('#8d949c')
    grilleMaterial.metalness = 0.55
    grilleMaterial.roughness = 0.4
    grilleMaterial.envMapIntensity = 0.28
    solidMaterial.color.set('#c8ced6')
    jointMaterial.color.set('#f3f6fa')
    revealMaterial.color.set('#1c2430')
    finMaterial.color.set('#9aa0aa')
    finMaterial.metalness = 0.4
    finMaterial.roughness = 0.46
    finMaterial.envMapIntensity = 0.2
    eastFacadeGlassMaterial.color.set('#173a64')
    eastFacadeGlassMaterial.metalness = 0.48
    eastFacadeGlassMaterial.roughness = 0.24
    eastFacadeGlassMaterial.envMapIntensity = 0.62
    eastFacadeGlassMaterial.emissive.set('#1b4f88')
    eastFacadeGlassMaterial.emissiveIntensity = 0.4
    eaveMaterial.color.set('#c5ced4')
    eaveMaterial.metalness = 0.2
    eaveMaterial.roughness = 0.5
    eaveMaterial.envMapIntensity = 0.16
    baseMaterial.color.set('#6a6764')
    baseMaterial.metalness = 0.02
    baseMaterial.roughness = 0.88
    baseMaterial.envMapIntensity = 0.1
    stoneMaterial.color.set('#8a867e')
    courtWallMaterial.color.set('#8a867e')
    deckMaterial.color.set('#6e6a64')
    grassMaterial.color.set('#1d2a22')
    grassMaterial.roughness = 0.96
    grassMaterial.envMapIntensity = 1
    pavingMaterial.color.set('#2a2e32')
    pavingMaterial.roughness = 0.88
    pavingMaterial.envMapIntensity = 1
    roadMaterial.color.set('#1a1d22')
    roadMaterial.roughness = 0.94
    roadMaterial.envMapIntensity = 1
    sidewalkMaterial.color.set('#2c3034')
    sidewalkMaterial.roughness = 0.88
    sidewalkMaterial.envMapIntensity = 1
    zebraMaterial.color.set('#d8d8d4')
    zebraMaterial.roughness = 0.7
    zebraMaterial.envMapIntensity = 1
  } else {
    curtainMaterial.color.set('#5f84b6')
    curtainMaterial.metalness = 0.98
    curtainMaterial.roughness = 0.036
    curtainMaterial.envMapIntensity = 1.75
    curtainMaterial.emissive.set('#000000')
    curtainMaterial.emissiveIntensity = 0
    grid.set('#142636')
    strength.value = 0.92
    grilleMaterial.color.set('#687c92')
    grilleMaterial.metalness = 0.55
    grilleMaterial.roughness = 0.46
    grilleMaterial.envMapIntensity = 0.38
    solidMaterial.color.set('#f4f5f7')
    jointMaterial.color.set('#5e7388')
    jointMaterial.metalness = 0.35
    jointMaterial.roughness = 0.5
    jointMaterial.envMapIntensity = 0.35
    revealMaterial.color.set('#5d6874')
    finMaterial.color.set('#a8b0be')
    finMaterial.metalness = 0.22
    finMaterial.roughness = 0.5
    finMaterial.envMapIntensity = 0.36
    eastFacadeGlassMaterial.color.set('#506b85')
    eastFacadeGlassMaterial.metalness = 0.84
    eastFacadeGlassMaterial.roughness = 0.18
    eastFacadeGlassMaterial.envMapIntensity = 1.2
    eastFacadeGlassMaterial.emissive.set('#000000')
    eastFacadeGlassMaterial.emissiveIntensity = 0
    eaveMaterial.color.set('#f4f8fa')
    eaveMaterial.metalness = 0.42
    eaveMaterial.roughness = 0.32
    eaveMaterial.envMapIntensity = 0.85
    // 照片 16/17 基座是暖灰 #aaa7a5，#d4c8bc 在 east 机位会读成偏米色 #c1bcb8。
    baseMaterial.color.set('#7f7b77')
    baseMaterial.metalness = 0.02
    baseMaterial.roughness = 0.88
    baseMaterial.envMapIntensity = 0.15
    stoneMaterial.color.set('#b0ada8')
    courtWallMaterial.color.set('#9a9692')
    deckMaterial.color.set('#d9d5cc')
    grassMaterial.color.set('#466e28')
    grassMaterial.roughness = 0.98
    grassMaterial.envMapIntensity = 0.85
    pavingMaterial.color.set('#bdd0de')
    pavingMaterial.roughness = 0.96
    pavingMaterial.envMapIntensity = 0.85
    roadMaterial.color.set('#202434')
    roadMaterial.roughness = 0.98
    roadMaterial.envMapIntensity = 0.82
    sidewalkMaterial.color.set('#cfe0e8')
    sidewalkMaterial.roughness = 0.96
    sidewalkMaterial.envMapIntensity = 0.85
    zebraMaterial.color.set('#e8e8e4')
    zebraMaterial.roughness = 0.8
    zebraMaterial.envMapIntensity = 0.84
  }
  const touched: Material[] = [
    curtainMaterial,
    grilleMaterial,
    solidMaterial,
    jointMaterial,
    revealMaterial,
    finMaterial,
    eastFacadeGlassMaterial,
    eaveMaterial,
    baseMaterial,
    stoneMaterial,
    courtWallMaterial,
    grassMaterial,
    pavingMaterial,
    deckMaterial,
    roadMaterial,
    sidewalkMaterial,
    zebraMaterial,
  ]
  touched.forEach((material) => {
    material.needsUpdate = true
  })
}
