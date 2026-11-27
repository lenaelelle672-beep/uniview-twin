import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CURTAIN_CACHE_KEYS } from '../../box-projected-env/plan'
import { curtainMaterial, eastFacadeGlassMaterial } from '../materials'
import {
  CURTAIN_DETAIL_KEY,
  arcFinDetailCompile,
  arcadeColumnDetailCompile,
  curtainDetailCompile,
  curtainDetailFragment,
  type DetailCompile,
  type DetailShader,
} from './shader'

function read(relative: string) {
  return readFileSync(new URL(relative, import.meta.url), 'utf8')
}

function blank(): DetailShader {
  return {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <opaque_fragment>',
  }
}

function count(text: string, piece: string) {
  return text.split(piece).length - 1
}

describe('幕墙和裙房近景细节', () => {
  it('首屏那版幕墙片段里三处原文各出现一次，细节接在格线之前', () => {
    const base = blank()
    ;(curtainMaterial.onBeforeCompile as unknown as DetailCompile)(base)
    for (const anchor of [
      'uniform float uDayGlass;',
      'float line = max(gasket.x, gasket.y * 0.25);',
      'gl_FragColor.rgb = mix(gl_FragColor.rgb, uGrid, line * uLine);',
    ]) {
      expect(count(base.fragmentShader, anchor)).toBe(1)
    }
    // 细节里的局部量都带 td 前缀，首屏片段里没有同名变量。
    expect(base.fragmentShader).not.toMatch(/\btd[A-Z]\w*/)

    const next = curtainDetailFragment(base.fragmentShader)
    expect(next).not.toBeNull()
    const text = next ?? ''
    expect(text).toContain('uniform float uTwinLitRooms;')
    expect(text).toContain('tdSlope * 2.35')
    expect(text.indexOf('tdFade = ')).toBeGreaterThan(text.indexOf('float line = max('))
    expect(text.indexOf('if (tdFade > 0.01)')).toBeGreaterThan(text.indexOf('if (uDayGlass > 0.5) {'))
    expect(text.indexOf('if (tdFade > 0.01)')).toBeLessThan(text.indexOf('uGrid, line * uLine'))
    // 首屏那版的每一行都还在。
    for (const line of base.fragmentShader.split('\n')) expect(text).toContain(line)
  })

  it('夜间亮窗只认自己的开关，白模和白天不走；远处淡出没有亮度跳变', () => {
    const base = blank()
    ;(curtainMaterial.onBeforeCompile as unknown as DetailCompile)(base)
    const text = curtainDetailFragment(base.fragmentShader) ?? ''
    expect(text).toContain('} else if (uTwinLitRooms > 0.5) {')
    // 夜间那一支按 tdFade 从原色过渡过去，tdFade 为 0 时就是原色。
    expect(text).toContain('gl_FragColor.rgb = mix(gl_FragColor.rgb, tdNight, tdFade);')
  })

  it('包一层之后先跑原来的编译，再挂开关；原文对不上时着色器不动', () => {
    const lit = { value: 0 }
    const shader = blank()
    curtainDetailCompile(curtainMaterial.onBeforeCompile as unknown as DetailCompile, lit)(shader)
    expect(shader.uniforms.uTwinLitRooms).toBe(lit)
    expect(shader.uniforms.uDayGlass).toBeDefined()
    expect(shader.fragmentShader).toContain('tdInside')

    const other = blank()
    curtainDetailCompile(() => {}, lit)(other)
    expect(other.fragmentShader).toBe('#include <common>\n#include <opaque_fragment>')
    expect(other.uniforms.uTwinLitRooms).toBeUndefined()
    expect(curtainDetailFragment('void main() {}')).toBeNull()
  })

  it('裙房铝翅和柱廊按世界高度压暗，实例网格乘上实例矩阵', () => {
    for (const [compile, name] of [
      [arcFinDetailCompile, 'vArcFinWorldY'],
      [arcadeColumnDetailCompile, 'vColWorldY'],
    ] as const) {
      const shader = blank()
      compile(shader)
      expect(shader.vertexShader).toContain(`varying float ${name};`)
      expect(shader.vertexShader).toContain(`${name} = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;`)
      expect(shader.fragmentShader).toContain(`varying float ${name};`)
      expect(shader.fragmentShader).toContain(`gl_FragColor.rgb *= 1.0 - max(${name}Low, ${name}High);`)
    }
  })

  it('着色器文本只在晚挂分包里，首屏文件不引用', () => {
    expect(eastFacadeGlassMaterial.onBeforeCompile).toBe(curtainMaterial.onBeforeCompile)
    expect(curtainMaterial.customProgramCacheKey()).toBe('twin-curtain-v4')
    expect(CURTAIN_CACHE_KEYS).toContain(CURTAIN_DETAIL_KEY)

    for (const file of ['../materials.ts', '../podiumArcFins.ts', '../podiumArcade.ts']) {
      const source = read(file)
      expect(source).not.toMatch(/facadeDetail|uTwinLitRooms|tdSlope|WorldY/)
    }
    for (const file of ['../../components/Scene.tsx', '../../components/scene/Tower.tsx', '../../components/scene/Podium.tsx']) {
      expect(read(file)).not.toMatch(/facadeDetail/)
    }
    const loop = read('../../components/scene/DemandLoop.tsx')
    expect(loop).toMatch(/import\('\.\.\/\.\.\/scene\/facadeDetail\/apply'\)/)
    expect(loop).not.toMatch(/from '\.\.\/\.\.\/scene\/facadeDetail/)

    const apply = read('./apply.ts')
    // 先在克隆上编好两种变体，再写回原材质。
    expect(apply).toMatch(/patch\.material\.clone\(\)/)
    expect(apply).toMatch(/for \(const clipped of \[false, true\]\)/)
    expect(apply.indexOf('await prewarm(')).toBeLessThan(apply.indexOf('for (const patch of list) dress(patch.material, patch)'))
  })
})
