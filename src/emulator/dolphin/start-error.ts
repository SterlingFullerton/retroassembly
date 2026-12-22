/** The Dolphin player couldn't start the game: Dolphin crashed, lost its graphics, or stopped before the game ran */
export class DolphinStartError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DolphinStartError'
  }
}
