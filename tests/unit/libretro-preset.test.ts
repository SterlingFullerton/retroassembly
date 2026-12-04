import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  parsePreset,
  parseShaderParameters,
  prepareShaderStage,
  resolveShaderPath,
} from '#@/emulator/libretro-preset.ts'

await describe('libretro presets', async () => {
  await it('reads each pass, quoted or not', () => {
    const preset = parsePreset(`
shaders = "2"
# a comment
shader0 = "shaders/one.glsl"
filter_linear0 = "false"
srgb_framebuffer0 = "true"
scale_type_x0 = "source"
scale_x0 = "1.000000"
scale_type_y0 = source
scale_y0 = 2
alias0 = FIRST
shader1 = ../other/two.glsl
filter_linear1 = true
scale_type1 = viewport
wrap_mode1 = repeat
`)
    assert.equal(preset.passes.length, 2)
    assert.deepEqual(preset.passes[0], {
      alias: 'FIRST',
      floatFramebuffer: false,
      frameCountMod: undefined,
      linear: false,
      mipmap: false,
      scale: { x: 1, y: 2 },
      scaleType: { x: 'source', y: 'source' },
      shader: 'shaders/one.glsl',
      srgbFramebuffer: true,
      wrapMode: 'clamp_to_border',
    })
    assert.deepEqual(preset.passes[1].scaleType, { x: 'viewport', y: 'viewport' })
    assert.equal(preset.passes[1].linear, true)
    assert.equal(preset.passes[1].wrapMode, 'repeat')
  })

  await it('leaves a pass with no scale type to be sized by where it is', () => {
    const [pass] = parsePreset('shaders = 1\nshader0 = a.glsl\n').passes
    assert.deepEqual(pass.scaleType, { x: undefined, y: undefined })
    assert.deepEqual(pass.scale, { x: 1, y: 1 })
  })

  await it('reads the parameters a preset sets', () => {
    const preset = parsePreset('shaders = 1\nshader0 = a.glsl\nparameters = "MASK;GLOW"\nMASK = 0.5\nGLOW = "2"\n')
    assert.deepEqual(preset.parameters, { GLOW: 2, MASK: 0.5 })
  })

  await it('works out a shader path from the preset folder', () => {
    assert.equal(resolveShaderPath('crt/', '../interpolation/shaders/quilez.glsl'), 'interpolation/shaders/quilez.glsl')
    assert.equal(resolveShaderPath('crt/', './shaders/zfast_crt.glsl'), 'crt/shaders/zfast_crt.glsl')
    assert.equal(resolveShaderPath('', 'stock.glsl'), 'stock.glsl')
  })

  await it("reads a shader's parameters and their defaults", () => {
    const source =
      '#pragma parameter MASK_DARK "Mask Dark" 0.5 0.0 1.0 0.05\n#pragma parameter CURVE "Curve" -1 -2 2 1\n'
    assert.deepEqual(parseShaderParameters(source), { CURVE: -1, MASK_DARK: 0.5 })
  })

  await it('chooses the stage and takes out the shader’s own version and pragmas', () => {
    const prepared = prepareShaderStage(
      '#version 120\n#pragma parameter A "A" 1 0 2 1\nvoid main() {}\n',
      'fragment',
      '100',
    )
    assert.ok(
      prepared.startsWith('#version 100\n#define FRAGMENT\n#define PARAMETER_UNIFORM\nprecision highp float;\n'),
    )
    assert.ok(!prepared.includes('#version 120'))
    assert.ok(!prepared.includes('#pragma'))
    assert.ok(!prepareShaderStage('void main() {}', 'vertex', '300 es').includes('precision'))
  })
})
