import { watchDraws } from '#@/emulator/draw-watch.ts'
import { type PictureArea, watchGamePicture } from '#@/emulator/game-picture.ts'
import { parsePreset, resolveShaderPath } from '#@/emulator/libretro-preset.ts'
import { createShaderRunner, type LoadedPreset } from '#@/emulator/shader-runner.ts'
import { fetchShaderFile } from './live-shader.ts'

// The host's own shader while playing together. The game is drawn plain while anyone's joined, as that's the picture
// they're sent; the host's shader is run here on a canvas of its own laid over the game's, on each frame the game draws,
// so the host sees what they'd see alone

interface Size {
  height: number
  width: number
}

/** The shader `id`, a preset from libretro's shaders, with the text of each of its passes */
export async function loadShaderPreset(id: string): Promise<LoadedPreset> {
  const preset = parsePreset(await fetchShaderFile(`${id}.glslp`))
  const folder = id.slice(0, id.lastIndexOf('/') + 1)
  const passes = await Promise.all(
    preset.passes.map(async (pass) => ({
      ...pass,
      source: await fetchShaderFile(resolveShaderPath(folder, pass.shader)),
    })),
  )
  return { parameters: preset.parameters, passes }
}

/**
 * Lays `preset` over the game on `canvas`, run on each frame it draws, until the function returned is called.
 * `coreSize` says the size of the core's frame. Throws if the shader can't run here
 */
export function showHostShader(canvas: HTMLCanvasElement, preset: LoadedPreset, coreSize: () => Size) {
  const layer = document.createElement('canvas')
  layer.dataset.testid = 'host-shader'
  Object.assign(layer.style, {
    display: 'none',
    pointerEvents: 'none',
    position: 'fixed',
    zIndex: getComputedStyle(canvas).zIndex,
  })
  const runner = createShaderRunner(layer, preset)
  // Just after the canvas, so it's over the game and under the menu
  canvas.after(layer)

  let area: PictureArea | undefined
  let pending = false
  let stopped = false

  function draw() {
    pending = false
    // A turned picture (see rotate-game.ts) is left as the emulator draws it
    if (stopped || !area || canvas.dataset.turned) {
      layer.style.display = 'none'
      return
    }
    const box = canvas.getBoundingClientRect()
    const ratio = globalThis.devicePixelRatio || 1
    const shown = {
      height: area.height * box.height,
      left: box.left + area.left * box.width,
      top: box.top + area.top * box.height,
      width: area.width * box.width,
    }
    const width = Math.max(1, Math.round(shown.width * ratio))
    const height = Math.max(1, Math.round(shown.height * ratio))
    if (layer.width !== width || layer.height !== height) {
      layer.width = width
      layer.height = height
    }
    Object.assign(layer.style, {
      display: '',
      height: `${shown.height}px`,
      left: `${shown.left}px`,
      top: `${shown.top}px`,
      width: `${shown.width}px`,
    })
    const size = coreSize()
    // Said on the layer, for whoever looks into how the picture's made
    layer.dataset.coreSize = `${size.width}x${size.height}`
    runner.render(
      canvas,
      {
        height: area.height * canvas.height,
        left: area.left * canvas.width,
        top: area.top * canvas.height,
        width: area.width * canvas.width,
      },
      size,
    )
  }

  const stopWatchingPicture = watchGamePicture(canvas, (found) => {
    area = found
  })
  // Drawn once the emulator's done drawing its frame: after its code has run, before the browser shows the picture,
  // while it can still be read
  const stopWatchingDraws = watchDraws(canvas, () => {
    if (!pending && !stopped) {
      pending = true
      queueMicrotask(draw)
    }
  })

  return () => {
    stopped = true
    stopWatchingDraws()
    stopWatchingPicture()
    runner.destroy()
    layer.remove()
  }
}
