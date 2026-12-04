import type { Nostalgist } from 'nostalgist'
import { shadersRepository } from '#@/consoles/assets.ts'
import { toCDNCacheUrl } from '#@/utils/isomorphic/cdn.ts'

// Changing a running game's shader, without starting it again: the pause menu's shader picker, and playing together,
// which has the host's picture clear while anyone's joined

// Where RetroArch looks for the shaders it steps through with SHADER_NEXT and SHADER_PREV (video_shader_dir)
const cycleDirectory = '/home/web_user/retroarch/bundle/shaders'
const repository = `https://cdn.jsdelivr.net/gh/${shadersRepository.repository}@${shadersRepository.version}/`

function mkdirs(fs: any, directory: string) {
  let current = ''
  for (const part of directory.split('/').filter(Boolean)) {
    current += `/${part}`
    try {
      fs.mkdir(current)
    } catch {}
  }
}

/** A file from libretro's shaders, by its path there */
export async function fetchShaderFile(path: string) {
  const response = await fetch(toCDNCacheUrl(repository + path))
  if (!response.ok) {
    throw new Error(`${response.status} ${path}`)
  }
  return response.text()
}

// The file RetroArch is pointed at: the only preset in its shader folder, so SHADER_NEXT always loads it again, whatever
// it loaded before. A look is shown by writing its preset here and sending SHADER_NEXT: nothing depends on counting
const lookPreset = `${cycleDirectory}/look.glslp`

// The shader files already put in each emulator
const writtenFiles = new WeakMap<object, Set<string>>()

/** Puts a look's preset, and the shader files it names (in lib/, beside it), in the emulator's file system */
async function writeLook(fs: any, written: Set<string>, id: string) {
  async function writeFile(path: string) {
    if (written.has(path)) {
      return
    }
    const target = `${cycleDirectory}/lib/${path}`
    mkdirs(fs, target.slice(0, target.lastIndexOf('/')))
    fs.writeFile(target, await fetchShaderFile(path))
    written.add(path)
  }
  // No shader is libretro's plain one, with square pixels
  let preset = 'shaders = 1\nshader0 = lib/stock.glsl\nfilter_linear0 = false\n'
  if (id) {
    const folder = id.slice(0, id.lastIndexOf('/') + 1)
    const original = await fetchShaderFile(`${id}.glslp`)
    const files: string[] = []
    preset = original.replaceAll(/^(?<key>\s*shader\d+\s*=\s*)"?(?<file>[^"\n]+?)"?\s*$/gmu, (...match) => {
      const { file, key } = match.at(-1) as Record<string, string>
      const path = folder + file.trim()
      files.push(path)
      return `${key}"lib/${path}"`
    })
    await Promise.all(files.map((file) => writeFile(file)))
  } else {
    await writeFile('stock.glsl')
  }
  fs.writeFile(lookPreset, preset)
}

/** Shows the shader `id` ('' for none) on the game `emulator` runs, once its files are in place. Throws if they can't be fetched */
export async function showLook(emulator: Pick<Nostalgist, 'getEmscriptenFS' | 'sendCommand'>, id: string) {
  let written = writtenFiles.get(emulator)
  if (!written) {
    written = new Set()
    writtenFiles.set(emulator, written)
  }
  await writeLook(emulator.getEmscriptenFS(), written, id)
  emulator.sendCommand('SHADER_NEXT')
}

// The picture plain, as libretro's own plain shader draws it, but for one thing: the core's frame size, InputSize, is
// read, if never to any effect, so RetroArch is asked for it and goes on telling it each frame (see core-frame-size.ts).
// libretro's own declares it and never reads it, and a compiler leaves out what's never read. Written here, it needs no
// download
const clearShader = `#if defined(VERTEX)
#if __VERSION__ >= 130
#define COMPAT_VARYING out
#define COMPAT_ATTRIBUTE in
#else
#define COMPAT_VARYING varying
#define COMPAT_ATTRIBUTE attribute
#endif
COMPAT_ATTRIBUTE vec4 VertexCoord;
COMPAT_ATTRIBUTE vec4 TexCoord;
COMPAT_VARYING vec4 TEX0;
uniform mat4 MVPMatrix;
void main() {
  gl_Position = MVPMatrix * VertexCoord;
  TEX0.xy = TexCoord.xy;
}
#elif defined(FRAGMENT)
#if __VERSION__ >= 130
#define COMPAT_VARYING in
#define COMPAT_TEXTURE texture
out vec4 FragColor;
#else
#define COMPAT_VARYING varying
#define FragColor gl_FragColor
#define COMPAT_TEXTURE texture2D
#endif
#ifdef GL_ES
precision highp float;
#endif
uniform vec2 InputSize;
uniform sampler2D Texture;
COMPAT_VARYING vec4 TEX0;
void main() {
  FragColor = COMPAT_TEXTURE(Texture, TEX0.xy);
  if (InputSize.x < 0.0) {
    FragColor.r = 1.0;
  }
}
#endif
`

/** Has the game `emulator` runs drawn plain, square pixels and nothing more, with the core's frame size told each frame */
export function showClearPicture(emulator: Pick<Nostalgist, 'getEmscriptenFS' | 'sendCommand'>) {
  const fs = emulator.getEmscriptenFS()
  mkdirs(fs, `${cycleDirectory}/lib`)
  fs.writeFile(`${cycleDirectory}/lib/clear.glsl`, clearShader)
  fs.writeFile(lookPreset, 'shaders = 1\nshader0 = lib/clear.glsl\nfilter_linear0 = false\n')
  emulator.sendCommand('SHADER_NEXT')
}

// The shader each emulator was started with, which auto-tuning may have turned off (see auto-tune.ts)
const launchedShaders = new WeakMap<object, string>()

/** Notes the shader `emulator` was started with: its id, or '' for none */
export function setLaunchedShader(emulator: object, shader: string) {
  launchedShaders.set(emulator, shader)
}

/** The shader `emulator` was started with, when that's known */
export function getLaunchedShader(emulator: object) {
  return launchedShaders.get(emulator)
}
