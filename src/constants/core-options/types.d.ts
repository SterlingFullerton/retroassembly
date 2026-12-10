/** One screen of a drawing: which of the DS's two it is, and where */
export interface DiagramScreen {
  h: number
  screen: 'bottom' | 'top'
  w: number
  x: number
  y: number
}
export type OptionDiagram = DiagramScreen[]

export interface CoreOption {
  defaultOption?: string
  /**
   * A small drawing of what a value does, where its name alone says little: by value, the screens it shows, each a
   * rectangle in a drawing 28 wide and 20 tall
   */
  diagrams?: Record<string, OptionDiagram>
  /** What a value is shown as, where the emulator's own name for it isn't one to read: by value */
  labels?: Record<string, string>
  name: string
  options: string[]
  title?: string
}
