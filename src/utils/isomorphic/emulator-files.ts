import { officialRetroArch, shadersRepository } from '../../consoles/assets.ts'
import { type CoreName, emulators } from '../../consoles/emulators.ts'
import { cdnHost } from './cdn.ts'

function getSource(core: string) {
  return emulators[core as CoreName]?.source
}

// Cores built for this fork and shipped with the app, from src/assets/cores; the page gets their addresses from
// bundled-cores.ts, since only the browser build can give them fingerprinted addresses
export function isBundledCore(core: string) {
  return getSource(core) === 'bundled'
}

/**
 * Emulators that aren't RetroArch cores but a player page of their own, shown in a frame and driven by messages (the
 * Dolphin web player, see emulator/dolphin/): none of what's RetroArch's (shaders, rewind, core options, playing
 * together) applies to them
 */
export function isFrameCore(core: string) {
  return getSource(core) === 'frame'
}

// Every emulator is served by the app: RetroArch's official ones packed into public/cores, in a folder that carries the
// version, so a browser keeps each file for good and picks up a new version at its new address; the rest built for this
// fork and bundled (bundled-cores.ts)
export function getCoreUrl(core: string) {
  return `/cores/retroarch-${officialRetroArch.version}/${core}_libretro.zip`
}

const shaderPrefix = new URL(`gh/${shadersRepository.repository}@${shadersRepository.version}`, cdnHost).href

const shaderFiles: Record<string, string[]> = {
  'crt/crt-easymode-halation': [
    'crt/shaders/crt-easymode-halation/linearize.glsl',
    'crt/shaders/crt-easymode-halation/blur_horiz.glsl',
    'crt/shaders/crt-easymode-halation/blur_vert.glsl',
    'crt/shaders/crt-easymode-halation/threshold.glsl',
    'crt/shaders/crt-easymode-halation/crt-easymode-halation.glsl',
  ],
  'crt/crt-hyllian': ['crt/shaders/zfast_crt.glsl'],
  'crt/crt-interlaced-halation': [
    'crt/shaders/crt-interlaced-halation/crt-interlaced-halation-pass0.glsl',
    'crt/shaders/crt-interlaced-halation/crt-interlaced-halation-pass1.glsl',
    'crt/shaders/crt-interlaced-halation/crt-interlaced-halation-pass2.glsl',
    'interpolation/shaders/quilez.glsl',
  ],
  'crt/zfast-crt': ['crt/shaders/zfast_crt.glsl'],
  'deblur/sedi': ['deblur/shaders/sedi-v1.0.glsl'],
  'handheld/gba-color': ['handheld/shaders/color/gba-color.glsl'],
  'handheld/vba-color': ['handheld/shaders/color/vba-color.glsl'],
  'handheld/zfast-lcd': ['handheld/shaders/zfast_lcd.glsl'],
  'sabr/sabr': ['sabr/shaders/sabr-v3.0.glsl'],
}

/** libretro's plain shader, square pixels and nothing more: what the pause menu switches a running game to for Off */
export const plainShaderUrl = `${shaderPrefix}/stock.glsl`

/** The preset followed by the shader files for a shader from libretro/glsl-shaders, e.g. `crt/crt-geom`. */
export function getShaderUrls(name?: string) {
  if (!name) {
    return []
  }
  const segments = name.split('/')
  segments.splice(-1, 0, 'shaders')
  const files = shaderFiles[name] || [`${segments.join('/')}.glsl`]
  return [`${name}.glslp`, ...files].map((file) => `${shaderPrefix}/${file}`)
}
