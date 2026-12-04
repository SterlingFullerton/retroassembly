// Reading libretro's GLSL shader presets (.glslp) and their shaders (.glsl), to run them outside RetroArch: on the
// host's screen while playing together, over the clear picture that's sent to guests. A preset names its shaders, one
// per pass, and how each pass is sized, filtered and stored; a shader holds its vertex and fragment stages in one file,
// one or the other chosen by a #define, and names its parameters in #pragma lines

/** How a pass's output is sized, across or down: by its input, by the screen's picture, or in pixels */
export type ScaleType = 'absolute' | 'source' | 'viewport'

/** How a pass's input is read past its edges */
export type WrapMode = 'clamp_to_border' | 'clamp_to_edge' | 'mirrored_repeat' | 'repeat'

export interface PresetPass {
  /** The name later passes read this pass's output by, if it has one */
  alias?: string
  /** Whether the output is kept in floating point */
  floatFramebuffer: boolean
  /** How many frames the frame count goes up to before it starts again from 0, if it does */
  frameCountMod?: number
  /** Whether the input is read smoothly, rather than pixel by pixel */
  linear: boolean
  /** Whether the input is read through smaller copies of itself when it's drawn smaller */
  mipmap: boolean
  scaleType: { x?: ScaleType; y?: ScaleType }
  scale: { x: number; y: number }
  /** The shader's path, as the preset gives it: from the preset's folder */
  shader: string
  /** Whether the output is kept in sRGB, which keeps dark colours finer */
  srgbFramebuffer: boolean
  wrapMode: WrapMode
}

export interface Preset {
  /** Parameters the preset sets, by name, over the shaders' own defaults */
  parameters: Record<string, number>
  passes: PresetPass[]
}

const wrapModes = new Set<string>(['clamp_to_border', 'clamp_to_edge', 'mirrored_repeat', 'repeat'])
const scaleTypes = new Set<string>(['absolute', 'source', 'viewport'])

/** A preset's settings, by key: each line `key = value`, the value quoted or not, and `#` starting a comment */
function readSettings(text: string) {
  const settings = new Map<string, string>()
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*(?<key>[\w.-]+)\s*=\s*(?<value>.*?)\s*$/u.exec(line.replace(/#.*$/u, ''))
    if (match?.groups) {
      settings.set(match.groups.key, match.groups.value.replace(/^"(?<inner>.*)"$/u, '$<inner>'))
    }
  }
  return settings
}

function isTrue(value: string | undefined) {
  return value === 'true' || value === '1'
}

function toNumber(value: string | undefined) {
  if (value === undefined || value === '') {
    return
  }
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

function toScaleType(value: string | undefined) {
  return value && scaleTypes.has(value) ? (value as ScaleType) : undefined
}

/** Reads a pass's settings by their key without its number */
function passSettings(settings: Map<string, string>, index: number) {
  return (key: string) => settings.get(`${key}${index}`)
}

/** A .glslp preset's passes and the parameters it sets */
export function parsePreset(text: string): Preset {
  const settings = readSettings(text)
  const count = toNumber(settings.get('shaders')) ?? 0
  const passes: PresetPass[] = []
  for (let index = 0; index < count; index += 1) {
    const shader = settings.get(`shader${index}`)
    if (!shader) {
      break
    }
    const get = passSettings(settings, index)
    const both = toScaleType(get('scale_type'))
    const scale = toNumber(get('scale')) ?? 1
    const wrap = get('wrap_mode')
    const frameCountMod = toNumber(get('frame_count_mod'))
    passes.push({
      alias: get('alias') || undefined,
      floatFramebuffer: isTrue(get('float_framebuffer')),
      frameCountMod: frameCountMod && frameCountMod > 0 ? frameCountMod : undefined,
      linear: isTrue(get('filter_linear')),
      mipmap: isTrue(get('mipmap_input')),
      scale: { x: toNumber(get('scale_x')) ?? scale, y: toNumber(get('scale_y')) ?? scale },
      scaleType: { x: toScaleType(get('scale_type_x')) ?? both, y: toScaleType(get('scale_type_y')) ?? both },
      shader,
      srgbFramebuffer: isTrue(get('srgb_framebuffer')),
      wrapMode: wrap && wrapModes.has(wrap) ? (wrap as WrapMode) : 'clamp_to_border',
    })
  }
  const parameters: Record<string, number> = {}
  for (const name of (settings.get('parameters') ?? '').split(';').filter(Boolean)) {
    const value = toNumber(settings.get(name))
    if (value !== undefined) {
      parameters[name] = value
    }
  }
  return { parameters, passes }
}

/** `path` from the folder `folder` (ending in /, or '' for the top), with `.` and `..` worked out */
export function resolveShaderPath(folder: string, path: string) {
  const parts: string[] = []
  for (const part of `${folder}${path}`.split('/')) {
    if (part === '..') {
      parts.pop()
    } else if (part && part !== '.') {
      parts.push(part)
    }
  }
  return parts.join('/')
}

/** A shader's parameters, from its `#pragma parameter NAME "Description" default min max step` lines, and their defaults */
export function parseShaderParameters(source: string) {
  const parameters: Record<string, number> = {}
  for (const match of source.matchAll(/^\s*#pragma\s+parameter\s+(?<name>\w+)\s+"[^"]*"\s+(?<value>[-+.\deE]+)/gmu)) {
    const value = Number(match.groups?.value)
    if (match.groups && Number.isFinite(value)) {
      parameters[match.groups.name] = value
    }
  }
  return parameters
}

/** The GLSL versions a shader is tried with: the newer, and the older one older shaders are written for */
export type ShaderVersion = '100' | '300 es'

/**
 * One stage of a libretro shader, ready to compile for WebGL: its own #version and #pragma lines taken out, and the
 * stage chosen and parameters made uniforms with #defines, as RetroArch does
 */
export function prepareShaderStage(source: string, stage: 'fragment' | 'vertex', version: ShaderVersion) {
  const body = source.replaceAll(/^\s*#(?:version|pragma)\b.*$/gmu, '')
  const header = [`#version ${version}`, `#define ${stage.toUpperCase()}`, '#define PARAMETER_UNIFORM']
  // WebGL has no precision for a fragment's numbers until one is given; a shader that gives its own replaces this
  if (stage === 'fragment') {
    header.push('precision highp float;')
  }
  return `${header.join('\n')}\n${body}`
}
