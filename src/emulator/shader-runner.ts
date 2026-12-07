import {
  parseShaderParameters,
  type PresetPass,
  prepareShaderStage,
  type ScaleType,
  type ShaderVersion,
  type WrapMode,
} from './libretro-preset.ts'

// Running a libretro shader preset on a canvas of our own, as RetroArch would on its own: each pass drawn into the next,
// the last onto the canvas. Its input is a game's picture taken off the emulator's canvas, where it's drawn plain and
// larger, and taken back to the size the core made it, so each pass sees what it would see inside RetroArch

/** A pass with its shader's text */
export interface LoadedPass extends PresetPass {
  source: string
}

/** A preset with its shaders' text, ready to run */
export interface LoadedPreset {
  parameters: Record<string, number>
  passes: LoadedPass[]
}

/** Where the picture is on the source, in its pixels from the top left */
export interface SourceRect {
  height: number
  left: number
  top: number
  width: number
}

interface Size {
  height: number
  width: number
}

interface Uniform {
  location: WebGLUniformLocation
  type: number
}

interface CompiledPass {
  attributes: Map<string, number>
  pass: LoadedPass
  program: WebGLProgram
  sampler: WebGLSampler
  uniforms: Map<string, Uniform>
  vertexArray: WebGLVertexArrayObject
}

interface Target {
  framebuffer: WebGLFramebuffer
  size: Size
  texture: WebGLTexture
}

// The picture is drawn as one rectangle, corner to corner, as RetroArch draws it: positions, where on the input to read,
// and a colour each corner, which some shaders mix in
const corners = [0, 0, 1, 0, 0, 1, 1, 1]
const positions = new Float32Array(corners.flatMap((value, index) => (index % 2 ? [value, 0, 1] : [value])))
const readAt = new Float32Array(corners.flatMap((value, index) => (index % 2 ? [value, 0, 0] : [value])))
const colours = new Float32Array(Array.from({ length: 16 }, () => 1))
// Drawing 0 to 1 across and up to the whole output
const projection = new Float32Array([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, 0, -1, -1, 0, 1])

// Taking the picture back to the core's size: one pixel read from the middle of each of the core's, upside down, as
// pictures in WebGL start at the bottom
const reduceVertex = `#version 300 es
in vec2 corner;
out vec2 at;
void main() {
  at = vec2(corner.x, 1.0 - corner.y);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`
const reduceFragment = `#version 300 es
precision highp float;
uniform sampler2D picture;
in vec2 at;
out vec4 colour;
void main() {
  colour = texture(picture, at);
}`

const versions: ShaderVersion[] = ['300 es', '100']

function compileShader(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) {
    throw new Error('No shader')
  }
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(log || 'The shader did not compile')
  }
  return shader
}

function linkProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()
  const shaders = [compileShader(gl, gl.VERTEX_SHADER, vertex), compileShader(gl, gl.FRAGMENT_SHADER, fragment)]
  for (const shader of shaders) {
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  for (const shader of shaders) {
    gl.deleteShader(shader)
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(log || 'The shader did not link')
  }
  return program
}

/** A libretro shader as a program, written as it is for the newer GLSL or the older: whichever compiles */
function linkLibretroShader(gl: WebGL2RenderingContext, source: string) {
  const errors: string[] = []
  for (const version of versions) {
    try {
      return linkProgram(
        gl,
        prepareShaderStage(source, 'vertex', version),
        prepareShaderStage(source, 'fragment', version),
      )
    } catch (error) {
      errors.push(`${version}: ${String(error)}`)
    }
  }
  throw new Error(errors.join('\n'))
}

function readUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const uniforms = new Map<string, Uniform>()
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let index = 0; index < count; index += 1) {
    const info = gl.getActiveUniform(program, index)
    const location = info && gl.getUniformLocation(program, info.name)
    if (info && location) {
      uniforms.set(info.name.replace(/\[0\]$/u, ''), { location, type: info.type })
    }
  }
  return uniforms
}

function readAttributes(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const attributes = new Map<string, number>()
  const count = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number
  for (let index = 0; index < count; index += 1) {
    const info = gl.getActiveAttrib(program, index)
    if (info) {
      attributes.set(info.name, gl.getAttribLocation(program, info.name))
    }
  }
  return attributes
}

function wrapOf(gl: WebGL2RenderingContext, mode: WrapMode) {
  if (mode === 'repeat') {
    return gl.REPEAT
  }
  if (mode === 'mirrored_repeat') {
    return gl.MIRRORED_REPEAT
  }
  // WebGL has no border to clamp to: the edge is nearest
  return gl.CLAMP_TO_EDGE
}

function makeSampler(gl: WebGL2RenderingContext, pass: PresetPass) {
  const sampler = gl.createSampler()
  const filter: number = pass.linear ? gl.LINEAR : gl.NEAREST
  let reduced = filter
  if (pass.mipmap) {
    reduced = pass.linear ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_NEAREST
  }
  gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, reduced)
  gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, filter)
  const wrap = wrapOf(gl, pass.wrapMode)
  gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, wrap)
  gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, wrap)
  return sampler
}

/** How large one side of a pass's output is: by its input, by the final picture, or in pixels */
export function scaledSide({
  input,
  scale,
  type,
  viewport,
}: {
  input: number
  scale: number
  type: ScaleType | undefined
  viewport: number
}) {
  const kind = type ?? 'source'
  if (kind === 'absolute') {
    return Math.max(1, Math.round(scale))
  }
  return Math.max(1, Math.round((kind === 'viewport' ? viewport : input) * scale))
}

function getContext(output: HTMLCanvasElement) {
  const gl = output.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    stencil: false,
  })
  if (!gl) {
    throw new Error('No WebGL2')
  }
  return gl
}

/**
 * Starts running `preset` on `output`: each `render()` takes the picture at `rect` on `source`, takes it back to
 * `coreSize`, and runs every pass on it onto `output` at the size it has. Throws if a shader won't compile, or the
 * browser has no WebGL2
 */
export function createShaderRunner(output: HTMLCanvasElement, preset: LoadedPreset) {
  const gl = getContext(output)
  const canFloat = Boolean(gl.getExtension('EXT_color_buffer_float'))

  function makeBuffer(data: Float32Array) {
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    return buffer
  }
  const positionBuffer = makeBuffer(positions)
  const readAtBuffer = makeBuffer(readAt)
  const colourBuffer = makeBuffer(colours)
  const cornerBuffer = makeBuffer(new Float32Array(corners))

  // The picture as taken off the source, and the program taking it back to the core's size
  const captured = gl.createTexture()
  let capturedSize: Size = { height: 0, width: 0 }
  const reduce = linkProgram(gl, reduceVertex, reduceFragment)
  const reduceArray = gl.createVertexArray()
  gl.bindVertexArray(reduceArray)
  gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer)
  const cornerAt = gl.getAttribLocation(reduce, 'corner')
  gl.enableVertexAttribArray(cornerAt)
  gl.vertexAttribPointer(cornerAt, 2, gl.FLOAT, false, 0, 0)
  const nearest = gl.createSampler()
  gl.samplerParameteri(nearest, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.samplerParameteri(nearest, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.samplerParameteri(nearest, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.samplerParameteri(nearest, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  // Each pass, compiled, with where its inputs go
  const compiled: CompiledPass[] = []
  const parameters: Record<string, number>[] = []
  try {
    for (const pass of preset.passes) {
      const program = linkLibretroShader(gl, pass.source)
      const attributes = readAttributes(gl, program)
      const vertexArray = gl.createVertexArray()
      gl.bindVertexArray(vertexArray)
      for (const [name, location] of attributes) {
        let buffer = readAtBuffer
        if (name === 'VertexCoord') {
          buffer = positionBuffer
        } else if (name === 'COLOR') {
          buffer = colourBuffer
        } else if (!name.endsWith('TexCoord')) {
          continue
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0)
      }
      compiled.push({
        attributes,
        pass,
        program,
        sampler: makeSampler(gl, pass),
        uniforms: readUniforms(gl, program),
        vertexArray,
      })
      parameters.push({ ...parseShaderParameters(pass.source), ...preset.parameters })
    }
  } catch (error) {
    destroy()
    throw error
  }
  gl.bindVertexArray(null)

  // Where each pass draws, but the last, which draws on the canvas; and the picture at the core's size, the first input
  const targets: (Target | undefined)[] = []
  let original: Target | undefined
  let frameCount = 0

  function makeTarget(old: Target | undefined, size: Size, pass?: PresetPass) {
    if (old && old.size.width === size.width && old.size.height === size.height) {
      return old
    }
    if (old) {
      gl.deleteTexture(old.texture)
      gl.deleteFramebuffer(old.framebuffer)
    }
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    let format: number = gl.RGBA8
    if (pass?.floatFramebuffer && canFloat) {
      format = gl.RGBA16F
    } else if (pass?.srgbFramebuffer) {
      format = gl.SRGB8_ALPHA8
    }
    const levels = Math.floor(Math.log2(Math.max(size.width, size.height))) + 1
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, size.width, size.height)
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { framebuffer, size, texture }
  }

  function setUniform(uniform: Uniform | undefined, ...values: number[]) {
    if (!uniform) {
      return
    }
    const { location, type } = uniform
    switch (type) {
      case gl.INT:
      case gl.BOOL:
        gl.uniform1i(location, Math.round(values[0]))
        break
      case gl.FLOAT:
        gl.uniform1f(location, values[0])
        break
      case gl.FLOAT_VEC2:
        gl.uniform2f(location, values[0], values[1])
        break
      case gl.FLOAT_MAT4:
        gl.uniformMatrix4fv(location, false, projection)
        break
      default:
        break
    }
  }

  function render(source: TexImageSource, rect: SourceRect, coreSize: Size) {
    if (gl.isContextLost() || rect.width < 1 || rect.height < 1) {
      return
    }
    const width = Math.round(rect.width)
    const height = Math.round(rect.height)
    // The picture's part of the source, and only that
    gl.bindTexture(gl.TEXTURE_2D, captured)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, Math.round(rect.left))
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, Math.round(rect.top))
    if (capturedSize.width === width && capturedSize.height === height) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, source)
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source)
      capturedSize = { height, width }
    }
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)

    // Taken back to the core's size
    original = makeTarget(original, coreSize)
    gl.bindFramebuffer(gl.FRAMEBUFFER, original.framebuffer)
    gl.viewport(0, 0, coreSize.width, coreSize.height)
    gl.useProgram(reduce)
    gl.bindVertexArray(reduceArray)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, captured)
    gl.bindSampler(0, nearest)
    gl.uniform1i(gl.getUniformLocation(reduce, 'picture'), 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    const viewport = { height: output.height, width: output.width }
    const outputs: Target[] = []
    let input = original
    for (const [index, { pass, program, sampler, uniforms, vertexArray }] of compiled.entries()) {
      const last = index === compiled.length - 1
      const size = last
        ? viewport
        : {
            height: scaledSide({
              input: input.size.height,
              scale: pass.scale.y,
              type: pass.scaleType.y,
              viewport: viewport.height,
            }),
            width: scaledSide({
              input: input.size.width,
              scale: pass.scale.x,
              type: pass.scaleType.x,
              viewport: viewport.width,
            }),
          }
      let target: Target | undefined
      if (!last) {
        target = makeTarget(targets[index], size, pass)
        targets[index] = target
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null)
      gl.viewport(0, 0, size.width, size.height)
      gl.useProgram(program)
      gl.bindVertexArray(vertexArray)

      // Its input, then every other picture it reads by name: the original, earlier passes by number back or from the
      // first, and by their aliases
      const named: [string, Target][] = [
        ['', input],
        ['Orig', original],
      ]
      for (const [earlier, done] of outputs.entries()) {
        named.push([`Pass${earlier + 1}`, done], [`PassPrev${index - earlier}`, done])
        const { alias } = compiled[earlier].pass
        if (alias) {
          named.push([alias, done])
        }
      }
      let unit = 0
      for (const [name, picture] of named) {
        // Its sizes, which a shader may read without reading the picture itself
        setUniform(uniforms.get(`${name}TextureSize`), picture.size.width, picture.size.height)
        setUniform(uniforms.get(`${name}InputSize`), picture.size.width, picture.size.height)
        const textureUniform = uniforms.get(`${name}Texture`)
        if (name !== '' && !textureUniform) {
          continue
        }
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, picture.texture)
        if (name === '' && pass.mipmap) {
          gl.generateMipmap(gl.TEXTURE_2D)
        }
        gl.bindSampler(unit, sampler)
        if (textureUniform) {
          gl.uniform1i(textureUniform.location, unit)
        }
        unit += 1
      }
      setUniform(uniforms.get('MVPMatrix'))
      setUniform(uniforms.get('FrameDirection'), 1)
      setUniform(uniforms.get('FrameCount'), pass.frameCountMod ? frameCount % pass.frameCountMod : frameCount)
      setUniform(uniforms.get('OutputSize'), size.width, size.height)
      for (const [name, value] of Object.entries(parameters[index])) {
        setUniform(uniforms.get(name), value)
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      if (target) {
        outputs.push(target)
        input = target
      }
    }
    for (let unit = 0; unit < 8; unit += 1) {
      gl.bindSampler(unit, null)
    }
    gl.bindVertexArray(null)
    frameCount += 1
  }

  function destroy() {
    if (gl.isContextLost()) {
      return
    }
    for (const target of [...targets, original]) {
      if (target) {
        gl.deleteTexture(target.texture)
        gl.deleteFramebuffer(target.framebuffer)
      }
    }
    for (const { program, sampler, vertexArray } of compiled) {
      gl.deleteProgram(program)
      gl.deleteSampler(sampler)
      gl.deleteVertexArray(vertexArray)
    }
    gl.deleteProgram(reduce)
    gl.deleteTexture(captured)
    // The canvas's context is let go with it
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  return { destroy, render }
}
