// What the server's API sends and takes, as the browser has it: loaded as JSON, so its dates are strings. The rows come
// from the database schema (src/databases/schema.ts), which the server's own tables follow
import type { PlatformName } from '#@/constants/platform.ts'
import type { ResolvedPreference } from '#@/constants/preference.ts'
import type {
  favoriteTable,
  gameSaveTable,
  launchRecordTable,
  romTable,
  sessionTable,
  stateTable,
} from '#@/databases/schema.ts'

/** A value as it arrives as JSON: dates as text */
export type Json<T> = T extends Date
  ? string
  : T extends (infer Item)[]
    ? Json<Item>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T

export type RomRow = Json<typeof romTable.$inferSelect>
// Its emulator options are kept as JSON and answered as what they are
export type State = Omit<Json<typeof stateTable.$inferSelect>, 'coreOptions'> & {
  coreOptions: null | Record<string, string>
}
export type GameSave = Json<typeof gameSaveTable.$inferSelect>
/** What a backup of a game's saves put back: see RestoreSaveBackup in the Go server */
export interface SaveBackupResult {
  gameSaves: number
  /** The game the backup was made from, when it's another and the player hasn't confirmed: nothing was put back */
  otherGame: null | { fileName: string; platform: string; title: string }
  states: number
}
/** A game the player has saves of: see ListSavedGames in the Go server */
export interface SavedGame {
  /** The pictures of the game the server has, when it knows */
  coverCandidates?: string[]
  fileName: string
  gameBoxartFileIds: string
  /** The name the player gave the game, or none */
  gameTitle: string
  gameSaves: number
  id: string
  /** False for a game that was removed from the library: its saves are kept */
  inLibrary: boolean
  /** The automatic snapshots past the newest few, which a clean-up deletes, and what they take */
  olderSnapshots: number
  olderSnapshotsSize: number
  platform: PlatformName
  rawGameMetadata?: { libretro?: { name?: null | string; platform?: null | string } | null } | null
  size: number
  snapshots: number
  title: string
  updatedAt: string
}

/** The player's saves by game, what they take on disk, and what they may take: 0 for no limit */
export interface SavesOverview {
  games: SavedGame[]
  quota: number
  used: number
}

/** What a backup of all a player's saves put back: see RestoreLibrarySaveBackup in the Go server */
export interface LibrarySaveBackupResult {
  /** For one of a backup's several files: what they share, which this was, counted from 1, and how many there are */
  backup?: string
  part?: number
  parts?: number
  games: number
  gameSaves: number
  /** How many of the backup's games aren't in the library, and the first few of them */
  notFound: number
  notFoundGames: { fileName: string; platform: string; title: string }[]
  states: number
}
export type Favorite = Json<typeof favoriteTable.$inferSelect>
export type LaunchRecord = Json<typeof launchRecordTable.$inferSelect>
export type Session = Json<typeof sessionTable.$inferSelect>
export type Preference = Json<ResolvedPreference>

export type Role = 'admin' | 'contributor' | 'player'

/** A user, as the server names them */
export interface User {
  /** The profile picture's file id, or null for the first letter of the username */
  avatarFileId?: null | string
  id: string
  libraryMode: number
  /** A player plays; a contributor also adds and edits games; an admin also deletes them and manages the accounts */
  role: Role
  username: string
}

/** An account, as the admins see it */
export interface Account extends User {
  createdAt: string
  /** The library's owner: the oldest admin, who can't be deleted or made an ordinary user */
  isSuper: boolean
  lastActivityAt: null | string
}

/** A game in an account's stats: how long and how often it was played, and when last */
export interface PlayedGame {
  lastPlayedAt: string
  launches: number
  rom: Rom
  seconds: number
}

/** A console (its name) or a genre in an account's stats, with the time and starts of its games */
export interface PlayedGroup {
  launches: number
  name: string
  seconds: number
}

/** What an account has played: totals, when it last played, its most played games, and its consoles and genres */
export interface AccountStats {
  consoles: PlayedGroup[]
  favorites: number
  firstPlayedAt: null | string
  lastPlayedAt: null | string
  gamesPlayed: number
  gamesStarted: number
  genres: PlayedGroup[]
  mostPlayed: PlayedGame[]
  playSeconds: number
  saveStates: number
}

/** An account signed in on this browser: the one in use, or one that can be switched to */
export interface DeviceAccount {
  avatarFileId: null | string
  /** The one in use */
  current: boolean
  id: string
  /** Switching to it asks for its password */
  locked: boolean
  username: string
}

/** A device the user is signed in on */
export interface SignedInDevice {
  createdAt: string
  /** The one asking */
  current: boolean
  id: string
  ip: null | string
  lastActivityAt: string
  userAgent: null | string
}

/** A game in a list: its row, how many discs it's on, and whether the player likes it */
export type Rom = RomRow & { discCount: number; isFavorite: boolean }

/** A game in a list of picks or a search */
export type PickedRom = RomRow & { discCount: number; isFavorite: boolean }

/** A game in the play history */
export interface PlayedRom {
  core: string
  count: number
  discCount: number
  fileId: null | string
  fileName: null | string
  gameBoxartFileIds: null | string
  gameName: null | string
  gameTitle: null | string
  id: string
  isFavorite: boolean
  lastLaunched: null | string
  launchboxGameId: null | number
  libretroGameId: null | string
  platform: string
  rawGameMetadata: RomRow['rawGameMetadata'] | null
}

/** A game with saves, for Home's "Continue" */
export interface SavedRom {
  createdAt: string
  discCount: number
  fileId: string
  fileName: string
  gameBoxartFileIds: null | string
  gameName: null | string
  gameTitle: null | string
  id: string
  isFavorite: boolean
  lastSaved: null | string
  launchboxGameId: null | number
  libretroGameId: null | string
  platform: PlatformName
  rawGameMetadata: RomRow['rawGameMetadata']
}

export interface Pagination {
  current: number
  pages: number
  size: number
  total: number
}

export const romLetters = ['#', ...'abcdefghijklmnopqrstuvwxyz'] as const
export type RomLetter = (typeof romLetters)[number]

/** Where a letter's games start, in a list sorted by name */
export interface RomLetterPage {
  /** Whether any game starts with it */
  has: boolean
  letter: RomLetter
  /** The page its first game is on */
  page: number
}

export interface Disc {
  fileId: string
  fileName: string
  id: string
  number: number
}

/** A list of games, with a search's query when it's a search */
export interface RomList {
  letters: RomLetterPage[] | undefined
  pagination: Pagination
  roms: Rom[]
  search: { query: string; searched: number } | undefined
}

/** What every page shares */
export interface CommonPageData {
  authMode: 'local' | 'oidc'
  cdnCache: boolean
  /** Where linked DS consoles after the host's run, each in a frame (CONSOLE_ORIGINS): none leaves linked play off */
  consoleOrigins: string[]
  currentUser: User
  detectedLanguage: string
  isLikelyDesktop: boolean
  language: string
  /** The limits as the server reads them (MAX_AUTO_STATES, MAX_ROMS, MAX_UPLOAD); games 0 is no limit */
  limits: {
    autoStatesPerGame: number
    games: number
    uploadAtOnce: number
  }
  preference: Preference
  title: string
}

export type LoginPageData =
  | { error: { message: string } | null; formType: 'oidc'; redirectTo: string; title: string }
  | {
      error: null
      formType: 'login' | 'register'
      redirectTo: string
      /** Whether anyone can create an account (OPEN_SIGNUP), not only the first */
      signupOpen: boolean
      title: string
    }
  | { redirect: string }

export interface LibraryLayoutData {
  recentlyLaunchedRoms: PlayedRom[]
}

export interface HomePageData {
  discs: Disc[]
  gameSave: GameSave | undefined
  heroReason: 'added' | 'played' | 'saved'
  inProgressRoms: SavedRom[]
  newAddedRoms: Rom[]
  overview: { consoles: { count: number; platform: PlatformName }[] }
  recentlySavedRoms: SavedRom[]
  rom: null | SavedRom
  state: null | State
  title: string
}

export type GamesPageData = RomList & { platformCount: number; title: string }
export type FavoritesPageData = RomList & { title: string }
export interface HistoryPageData {
  page: number
  pagination: Pagination
  roms: PlayedRom[]
  search: { query: string } | undefined
  title: string
}
export interface ConsolesPageData {
  consoles: { count: number; platform: PlatformName }[]
  title: string
}
export type PlatformPageData =
  | (RomList & { favorite: boolean; platform: PlatformName; title: string })
  | { redirect: { platform: string } }
export type RomPageData =
  | {
      discs: Disc[]
      gameSave: GameSave | undefined
      rom: Rom
      /** The game's own save is newer than its newest snapshot, as after playing it on the server */
      startFromSave?: boolean
      state: State
      states: State[]
      title: string
    }
  | { redirect: { fileName: string; platform: string } }

export interface SearchPage {
  pagination: Pagination
  platform: PlatformName | undefined
  query: string
  roms: PickedRom[]
  trimmedQuery: string
}

/** A genre or a publisher among a list's games, and how many of the games have it; '-' is the games with none */
export interface FacetValue {
  count: number
  value: string
}

/** The genres and the publishers of a list's games, the most common first */
export interface ListFacets {
  genres: FacetValue[]
  publishers: FacetValue[]
}

export interface SearchCounts {
  favorites: number
  games: number
  history: number
  platforms: Partial<Record<PlatformName, number>>
}

/** A file a scan of the games folder on the server found, by its path in the folder */
export interface LibraryScanItem {
  path: string
  platform?: string
  /** Why it wasn't added: "console" (no console known for it), "duplicate" (a game of that name is in the library), "limit", "name", or the error */
  reason?: string
}

/** What a scan of the games folder on the server did: the lists hold the first files of each kind, the counts all */
export interface LibraryScanReport {
  added: LibraryScanItem[]
  addedCount: number
  biosCount: number
  bioses: LibraryScanItem[]
  error?: string
  finishedAt?: string
  known: number
  missing: LibraryScanItem[]
  missingCount: number
  skipped: LibraryScanItem[]
  skippedCount: number
  startedAt: string
}

/** Whether the server has a games folder (LIBRARY_DIR), whether a scan of it is running, and the last one's report */
export interface LibraryScanStatus {
  folder: boolean
  last: LibraryScanReport | null
  running: boolean
}
