/**
 * The Dolphin player couldn't start the game, or stopped it: Dolphin crashed or lost its graphics, or (`boot`) the game
 * ended before its first picture, as a damaged disc or one Dolphin can't run does. `log` has Dolphin's last messages
 */
export class DolphinStartError extends Error {
  boot: boolean
  log: string[]
  constructor(message: string, { boot = false, log = [] }: { boot?: boolean; log?: string[] } = {}) {
    super(message)
    this.name = 'DolphinStartError'
    this.boot = boot
    this.log = log
  }
}
