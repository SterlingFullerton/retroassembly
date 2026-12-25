// What's plugged into a Wii game's Wii Remote in the Dolphin player: a Nunchuk, or nothing. Kept on this device for
// each game, and given to the player as the game starts (settings.wiimoteExtension), so a change applies at the next
// start. A game the player hasn't chosen for gets a Nunchuk, but for the few that won't play with one

export type WiiExtension = 'none' | 'nunchuk'

// The games that refuse to start with a Nunchuk plugged in, by the start of their game id: Wii Sports (RSPE01, RSPP01…)
const withoutNunchuk = ['RSP']

/**
 * What a game gets when the player hasn't chosen: by its game id, which the player says once the game runs and is
 * remembered for the next start, or before the first one by its title
 */
export function getDefaultWiiExtension({ gameId, title }: { gameId?: string; title?: string }): WiiExtension {
  if (gameId) {
    return withoutNunchuk.some((prefix) => gameId.toUpperCase().startsWith(prefix)) ? 'none' : 'nunchuk'
  }
  return title && /\bwii\s*sports\b(?!\s*resort)/iu.test(title) ? 'none' : 'nunchuk'
}

function chosenKey(romId: string) {
  return `retroassembly-wii-extension:${romId}`
}

function gameIdKey(romId: string) {
  return `retroassembly-wii-game-id:${romId}`
}

const listeners = new Set<() => void>()

/** What the player chose for the game, if they have */
export function readChosenWiiExtension(romId: string): undefined | WiiExtension {
  try {
    const value = localStorage.getItem(chosenKey(romId))
    return value === 'none' || value === 'nunchuk' ? value : undefined
  } catch {}
}

export function chooseWiiExtension(romId: string, extension: WiiExtension) {
  try {
    localStorage.setItem(chosenKey(romId), extension)
  } catch {}
  for (const listener of listeners) {
    listener()
  }
}

/** The game id the player said the game has, the last time it ran here */
export function readWiiGameId(romId: string) {
  try {
    return localStorage.getItem(gameIdKey(romId)) ?? undefined
  } catch {}
}

export function rememberWiiGameId(romId: string, gameId: string) {
  try {
    localStorage.setItem(gameIdKey(romId), gameId)
  } catch {}
  for (const listener of listeners) {
    listener()
  }
}

/** What the game is to get: the player's choice, or the default for it */
export function getWiiExtension(romId: string, title?: string) {
  return readChosenWiiExtension(romId) ?? getDefaultWiiExtension({ gameId: readWiiGameId(romId), title })
}

export function subscribeWiiExtension(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
