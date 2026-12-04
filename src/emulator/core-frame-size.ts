import type { DrawingContext } from './draw-watch.ts'

// The size of the frame the emulator's core makes, before RetroArch draws it on the screen: the picture a shader is
// given, in its own pixels (320 by 240, say, or larger for a core drawing at a higher resolution). RetroArch says it to
// its shader each frame, as the InputSize uniform; this listens in. Running a shader outside RetroArch on what RetroArch
// drew, it's how many pixels to take the picture back to

type UniformSetter = (this: DrawingContext, location: WebGLUniformLocation | null, ...values: unknown[]) => unknown
type LocationGetter = (this: DrawingContext, program: WebGLProgram, name: string) => WebGLUniformLocation | null

function prototypes() {
  return [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]
    .filter((context) => typeof context === 'function')
    .map((context) => context.prototype as unknown as Record<string, unknown>)
}

/** Notes the InputSize uniform's place in each program drawing on `canvas`, until the function returned is called */
function watchLocations(
  prototype: Record<string, unknown>,
  canvas: HTMLCanvasElement,
  inputSizes: WeakSet<WebGLUniformLocation>,
) {
  const getLocation = prototype.getUniformLocation as LocationGetter
  function watchedGetLocation(this: DrawingContext, program: WebGLProgram, name: string) {
    const location = Reflect.apply(getLocation, this, [program, name])
    if (location && name === 'InputSize' && this.canvas === canvas) {
      inputSizes.add(location)
    }
    return location
  }
  prototype.getUniformLocation = watchedGetLocation
  return () => {
    if (prototype.getUniformLocation === watchedGetLocation) {
      prototype.getUniformLocation = getLocation
    }
  }
}

/** Calls `tell` with what's set at the places in `inputSizes` by the setter `name`, until the function returned is called */
function watchSetter(
  prototype: Record<string, unknown>,
  name: string,
  { inputSizes, tell }: { inputSizes: WeakSet<WebGLUniformLocation>; tell: (width: number, height: number) => void },
) {
  const set = prototype[name] as UniformSetter
  function watchedSet(this: DrawingContext, location: WebGLUniformLocation | null, ...values: unknown[]) {
    if (location && inputSizes.has(location)) {
      const [first, second] = values
      if (typeof first === 'number' && typeof second === 'number') {
        tell(first, second)
      } else if (first && typeof first === 'object' && 'length' in first) {
        const list = first as ArrayLike<number>
        tell(list[0], list[1])
      }
    }
    return Reflect.apply(set, this, [location, ...values])
  }
  prototype[name] = watchedSet
  return () => {
    if (prototype[name] === watchedSet) {
      prototype[name] = set
    }
  }
}

/**
 * Calls `onSize` with the core's frame size whenever RetroArch tells the shader drawing on `canvas` a new one, until
 * the function it returns is called. Only once a shader's been set up while this listens: it's best started before
 * the shader is changed
 */
export function watchCoreFrameSize(
  canvas: HTMLCanvasElement,
  onSize: (size: { height: number; width: number }) => void,
) {
  const inputSizes = new WeakSet<WebGLUniformLocation>()
  let known = { height: 0, width: 0 }
  const restore: (() => void)[] = []

  function tell(width: number, height: number) {
    if (width > 0 && height > 0 && (width !== known.width || height !== known.height)) {
      known = { height: Math.round(height), width: Math.round(width) }
      onSize(known)
    }
  }

  for (const prototype of prototypes()) {
    if (Object.hasOwn(prototype, 'getUniformLocation')) {
      restore.push(watchLocations(prototype, canvas, inputSizes))
    }
    for (const name of ['uniform2f', 'uniform2fv']) {
      if (Object.hasOwn(prototype, name)) {
        restore.push(watchSetter(prototype, name, { inputSizes, tell }))
      }
    }
  }

  return () => {
    for (const each of restore.splice(0)) {
      each()
    }
  }
}
