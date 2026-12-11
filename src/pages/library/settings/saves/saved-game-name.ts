import { getConsole } from '#@/consoles/registry.ts'
import { getRomGoodcodes } from '#@/utils/client/library.ts'

interface Named {
  fileName: string
  gameTitle: string
  platform: string
  title: string
}

/**
 * A game's name as the library shows it: the one the player gave it, or its file's without the codes. An arcade
 * game's file is a short code (gng.zip), so it goes by the name the server found for it
 */
export function nameOf({ fileName, gameTitle, platform, title }: Named) {
  if (getConsole(platform)?.zipIsGame && title && title !== fileName) {
    return getRomGoodcodes({ gameTitle, name: title }).rom
  }
  return getRomGoodcodes({ fileName, gameTitle, platform }).rom
}
