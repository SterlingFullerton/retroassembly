/** The browser lacks what the Dolphin player needs, such as WebAssembly JSPI: Safari, or an older Chrome or Firefox */
export class DolphinUnsupportedError extends Error {
  missing: string[]
  constructor(missing: string[]) {
    super(`This browser can't run the Dolphin player: it lacks ${missing.join(', ')}`)
    this.name = 'DolphinUnsupportedError'
    this.missing = missing
  }
}
