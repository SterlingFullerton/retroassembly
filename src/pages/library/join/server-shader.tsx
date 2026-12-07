import { useEffect, useRef } from 'react'
import type { PlatformName } from '#@/constants/platform.ts'
import type { Preference } from '#@/constants/preference.ts'
import type { PictureArea } from '#@/emulator/game-picture.ts'
import { createShaderRunner } from '#@/emulator/shader-runner.ts'
import { ShaderPicker } from '#@/pages/library/components/emulator-portal/game-overlay/shader-picker.tsx'
import { loadShaderPreset } from '#@/pages/library/components/emulator-portal/host-shader-layer.ts'
import { saveDeviceSettings } from '#@/pages/library/hooks/device-settings.ts'
import { usePreference } from '#@/pages/library/hooks/use-preference.ts'

// A game on the server with the player's own shader, as on this device: the server sends the game's picture at the
// size the game draws it, and the shader runs over it here, on a canvas laid over the video, on each frame that arrives

/** The shader for games of `platform` on this device: the console's own, else the one for all consoles. '' for none */
export function getServerShader(preference: Preference, platform: string | undefined) {
  if (!platform) {
    return ''
  }
  const own = preference.emulator.platform[platform as PlatformName]?.shader
  return own === 'inherit' || own === undefined ? preference.emulator.shader || '' : own || ''
}

// The shader the layer shows, and whether it's running, so the picker can say when one can't run here
let shown: { id: string; state: 'failed' | 'loading' | 'ready' } = { id: '', state: 'ready' }
let layers = 0
const waiting = new Set<() => void>()

function report(id: string, state: typeof shown.state) {
  shown = { id, state }
  for (const check of waiting) {
    check()
  }
}

/** Done once the layer runs shader `id`; throws if it can't. Done at once with no game to run it over */
function waitForShader(id: string) {
  return new Promise<void>((resolve, reject) => {
    function check() {
      if (layers > 0 && (shown.id !== id || shown.state === 'loading')) {
        return
      }
      waiting.delete(check)
      if (layers > 0 && shown.state === 'failed') {
        reject(new Error(`The shader ${id} could not run here`))
      } else {
        resolve()
      }
    }
    waiting.add(check)
    check()
  })
}

/** `shader` run over the game's picture, at `area` on `video`, filling the box the picture fills */
export function ServerShaderLayer({
  area,
  shader,
  video,
}: Readonly<{ area: PictureArea; shader: string; video: React.RefObject<HTMLVideoElement | null> }>) {
  const box = useRef<HTMLDivElement>(null)
  const areaRef = useRef(area)
  useEffect(() => {
    areaRef.current = area
  }, [area])

  useEffect(() => {
    layers += 1
    return () => {
      layers -= 1
    }
  }, [])

  useEffect(() => {
    const source = video.current
    const holder = box.current
    if (!source || !holder) {
      return
    }
    if (!shader) {
      report('', 'ready')
      return
    }
    report(shader, 'loading')
    let stopped = false
    let runner: ReturnType<typeof createShaderRunner> | undefined
    let frameRequest: number | undefined
    const canvas = document.createElement('canvas')
    canvas.dataset.testid = 'server-shader'
    canvas.className = 'absolute inset-0 size-full'
    canvas.style.visibility = 'hidden'

    function draw() {
      if (!runner || !source?.videoWidth) {
        return
      }
      const ratio = globalThis.devicePixelRatio || 1
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      const { current } = areaRef
      const rect = {
        height: current.height * source.videoHeight,
        left: current.left * source.videoWidth,
        top: current.top * source.videoHeight,
        width: current.width * source.videoWidth,
      }
      // The server sends the picture at the size the game draws it, so that's the game's own size
      runner.render(source, rect, { height: Math.round(rect.height), width: Math.round(rect.width) })
      canvas.style.visibility = ''
    }

    function onFrame() {
      draw()
      frameRequest = source?.requestVideoFrameCallback(onFrame)
    }

    // Drawn again when the box changes size, as a paused game sends no frames
    const resizing = new ResizeObserver(draw)

    async function start() {
      try {
        const preset = await loadShaderPreset(shader)
        if (stopped) {
          return
        }
        holder?.append(canvas)
        runner = createShaderRunner(canvas, preset)
        draw()
        frameRequest = source?.requestVideoFrameCallback(onFrame)
        resizing.observe(canvas)
        report(shader, 'ready')
      } catch (error) {
        console.warn('The shader could not be run over the game', error)
        canvas.remove()
        if (!stopped) {
          report(shader, 'failed')
        }
      }
    }
    // oxlint-disable-next-line typescript/no-floating-promises -- start() answers for its own failures
    start()

    return () => {
      stopped = true
      if (frameRequest !== undefined) {
        source.cancelVideoFrameCallback(frameRequest)
      }
      resizing.disconnect()
      runner?.destroy()
      canvas.remove()
    }
  }, [shader, video])

  return <div className='pointer-events-none absolute inset-0' ref={box} />
}

/**
 * The shader of a game on the server, in its pause menu's settings: kept for the console on this device, as a game
 * played here keeps it, and shown on the game at once
 */
export function ServerShaderPicker({ platform }: Readonly<{ platform: string }>) {
  const { preference } = usePreference()
  const own = preference.emulator.platform[platform as PlatformName]?.shader
  const forAll = preference.emulator.shader || ''
  const startsInherited = own === 'inherit' || own === undefined

  async function apply(id: string, inherit: boolean) {
    saveDeviceSettings({ emulator: { platform: { [platform]: { shader: inherit ? 'inherit' : id } } } })
    await waitForShader(id)
  }

  return (
    <ShaderPicker
      apply={apply}
      forAll={forAll}
      startId={getServerShader(preference, platform)}
      startInherited={startsInherited}
    />
  )
}
