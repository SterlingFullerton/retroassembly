/** The disc list the emulator reads to play a game's discs as one, in disc order */
export function createDiscList(fileNames: string[]) {
  return `${fileNames.join('\n')}\n`
}
