export interface CoreOption {
  defaultOption?: string
  /** What a value is shown as, where the emulator's own name for it isn't one to read: by value */
  labels?: Record<string, string>
  name: string
  options: string[]
  title?: string
}
