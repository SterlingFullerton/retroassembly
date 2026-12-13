// The server's API routes, with what each takes and sends. The server is the Go server (server/internal/web); this file
// is kept in step with it by hand, and the end-to-end tests use every route the pages use
import type { PlatformName } from '#@/constants/platform.ts'
import type { PreferenceSnippet } from '#@/constants/preference.ts'
import type { Endpoint, NoInput, UrlOf } from './request.ts'
import type {
  LibraryScanStatus,
  Account,
  AccountStats,
  CommonPageData,
  ConsolesPageData,
  DeviceAccount,
  Favorite,
  FavoritesPageData,
  GamesPageData,
  GameSave,
  HistoryPageData,
  HomePageData,
  LibraryLayoutData,
  ListFacets,
  LoginPageData,
  PickedRom,
  PlatformPageData,
  PlayedRom,
  Pagination,
  Preference,
  RomPageData,
  RomRow,
  LibrarySaveBackupResult,
  SavesOverview,
  SaveBackupResult,
  SearchCounts,
  SearchPage,
  Session,
  SignedInDevice,
  State,
  User,
} from './types.ts'

interface Id {
  param: { id: string }
}
/** A save state of a game on the NAS: kept there, for whoever started the game */
interface NASState {
  created: string
  id: string
  size: number
}

/** A list's sort, order, page and search, as the page has them in its address */
interface ListQuery {
  query?: Record<string, string | string[]>
}

export interface ApiRoutes {
  auth: {
    accounts: {
      ':id': { $delete: Endpoint<Id, { success: boolean }> }
      $delete: Endpoint<NoInput, { success: boolean }>
      $get: Endpoint<NoInput, DeviceAccount[]>
    }
    login: {
      $post: Endpoint<{ form: { add?: string; password: string; username: string } }, { session: Session; user: User }>
    }
    password: { $patch: Endpoint<{ form: { new_password: string; password: string } }, true> }
    register: { $post: Endpoint<{ form: { password: string; username: string } }, { session: Session; user: User }> }
    switch: { $post: Endpoint<{ form: { password?: string; userId: string } }, { success: boolean }> }
    switch_lock: { $put: Endpoint<{ form: { locked: string } }, { locked: boolean }> }
  }
  favorites: {
    ':romId': { $delete: Endpoint<{ param: { romId: string } }, null> }
    $post: Endpoint<{ json: { romId: string } }, Favorite>
    $url: UrlOf<{ param: { romId: string } }>
  }
  /** Deletes the player's automatic snapshots past the newest few: of one game, or of every game */
  older_snapshots: { $delete: Endpoint<{ query?: { rom?: string } }, { size: number; snapshots: number }> }
  /** The player's saves by game, and deleting all of a game's */
  saves: {
    ':rom': {
      $delete: Endpoint<{ param: { rom: string } }, { gameSaves: number; snapshots: number }>
      /** The player's own snapshots of the game, taken by hand and automatic */
      snapshots: { $get: Endpoint<{ param: { rom: string } }, State[]> }
    }
    $get: Endpoint<NoInput, SavesOverview>
  }
  /** All the player's saves as one zip. Its GET is a link's address, but for asking whether there are any to back up */
  saves_backup: {
    $get: Endpoint<
      { query: { check: '1'; states?: '0' } },
      { backup: string; games: number; parts: { games: number; size: number }[] }
    >
    $post: Endpoint<{ form: { file: File } }, LibrarySaveBackupResult>
  }
  game_saves: {
    ':id': { restore: { $post: Endpoint<Id, GameSave> } }
    $get: Endpoint<{ query: { core: string; rom: string } }, GameSave[]>
    $post: Endpoint<
      { form: { clientId?: string; core: string; file: Blob; fileType?: string; rom: string; savedAgo?: string } },
      GameSave
    >
  }
  library: {
    scan: {
      $get: Endpoint<NoInput, LibraryScanStatus>
      $post: Endpoint<NoInput, { running: true }>
    }
  }
  launch_records: {
    $get: Endpoint<{ query?: { page?: string; page_size?: string } }, { pagination: Pagination; roms: PlayedRom[] }>
    $post: Endpoint<{ form: { core: string; rom: string } }, null>
  }
  play_time: { $post: Endpoint<{ form: { rom: string; seconds: string } }, null> }
  pages: {
    common: { $get: Endpoint<{ query?: { path?: string } }, CommonPageData> }
    library: {
      $get: Endpoint<NoInput, LibraryLayoutData>
      consoles: { $get: Endpoint<NoInput, ConsolesPageData> }
      favorites: { $get: Endpoint<ListQuery, FavoritesPageData> }
      history: { $get: Endpoint<ListQuery, HistoryPageData> }
      home: { $get: Endpoint<NoInput, HomePageData> }
      platform: {
        $get: Endpoint<{ query: NonNullable<ListQuery['query']> & { platform: string } }, PlatformPageData>
      }
      rom: { $get: Endpoint<{ query: { file_name: string; platform: string } }, RomPageData> }
      roms: { $get: Endpoint<ListQuery, GamesPageData> }
    }
    login: { $get: Endpoint<{ query?: { error?: string; redirect_to?: string } }, LoginPageData> }
  }
  nas_games: {
    ':code': {
      $delete: Endpoint<{ param: { code: string } }, null>
      states: {
        ':state': { load: { $post: Endpoint<{ param: { code: string; state: string } }, true> } }
        $get: Endpoint<{ param: { code: string } }, NASState[]>
        $post: Endpoint<{ param: { code: string } }, NASState>
      }
    }
    cores: { $get: Endpoint<NoInput, string[]> }
    $post: Endpoint<
      { json: { controls: string; core: string; linked?: boolean; rom: string; saveFileType?: string } },
      { code: string }
    >
  }
  play_together: {
    invitations: {
      ':code': {
        $delete: Endpoint<{ param: { code: string } }, null>
        $get: Endpoint<
          { param: { code: string } },
          {
            controls: string
            core?: string
            host: string
            /** The host's profile picture's file id, when they have one */
            hostAvatar?: string
            offer: string
            /** For a game on the server, the place the answer is for */
            place?: string
            platform?: string
            /** For a console of a linked DS game, the guest's own copy of its game, whose save they bring, if any */
            save?: { rom?: string }
            title: string
          }
        >
        answer: {
          $get: Endpoint<{ param: { code: string } }, { answer: string; guest?: string; restart?: string } | null>
          /** The token the two make their connection again by, should it be lost, when there's one */
          $post: Endpoint<
            { json: { answer: string; place?: string }; param: { code: string } },
            true | { restart: string }
          >
        }
      }
      $get: Endpoint<
        NoInput,
        {
          code: string
          controls: string
          host: string
          /** The host's profile picture's file id, when they have one */
          hostAvatar?: string
          /** The second console of a linked pair on the server, listed for a friend until one joins it */
          secondConsole?: boolean
          title: string
        }[]
      >
      $post: Endpoint<
        { json: { controls: string; core?: string; offer: string; platform?: string; rom?: string; title: string } },
        { code: string }
      >
    }
    address: {
      $get: Endpoint<
        NoInput,
        { address: string; iceServers?: { credential: string; urls: string[]; username: string }[] }
      >
    }
    /** A host and guest's mailbox for making their lost connection again, by the token each was given */
    restarts: {
      ':token': {
        $delete: Endpoint<{ param: { token: string } }, null>
        $get: Endpoint<{ param: { token: string } }, true>
        answer: {
          $get: Endpoint<{ param: { token: string }; query: { round: string } }, { answer: string } | null>
          $post: Endpoint<{ json: { answer: string }; param: { token: string }; query: { round: string } }, true>
        }
        offer: {
          $get: Endpoint<
            { param: { token: string }; query: { after: string } },
            { offer: string; round: number } | null
          >
          $post: Endpoint<{ json: { offer: string }; param: { token: string } }, { round: number }>
        }
      }
    }
  }
  preference: {
    $get: Endpoint<NoInput, Preference>
    $post: Endpoint<{ json: PreferenceSnippet }, Preference>
    bioses: {
      $delete: Endpoint<{ query: { file_name: string; platform: PlatformName } }, Preference>
      $post: Endpoint<{ form: { file: File; platform: PlatformName } }, Preference>
    }
  }
  roms: {
    ':id': {
      $delete: Endpoint<Id, null>
      $patch: Endpoint<
        Id & {
          form: {
            gameBoxartFileIds?: string
            gameDescription?: string
            gameDeveloper?: string
            gameGenres?: string
            gameName?: string
            gamePlayers?: string
            gamePublisher?: string
            gameReleaseDate?: string
            gameThumbnailFileIds?: string
            gameTitle?: string
          }
        },
        RomRow
      >
      boxart: {
        $delete: Endpoint<Id, null>
        $post: Endpoint<Id & { form: { file: File } }, null | string>
      }
      launch_records: { $delete: Endpoint<Id, null> }
      /** Its GET, the backup itself, is a link's address rather than a call */
      saves_backup: { $post: Endpoint<Id & { form: { confirm?: string; file: File } }, SaveBackupResult> }
      states: { $get: Endpoint<Id & { query?: { type?: 'auto' | 'manual' } }, State[]> }
      thumbnail: {
        ':thumbnailId{.+}': { $delete: Endpoint<{ param: { id: string; thumbnailId: string } }, null | string> }
        $post: Endpoint<Id & { form: { file: File } }, null | string>
      }
    }
    $delete: Endpoint<{ query: { ids: string } }, null>
    $post: Endpoint<{ form: { file: File; md5?: string; platform: PlatformName } }, RomRow>
    by_files: {
      $get: Endpoint<
        { query: { ids: string } },
        { fileId: string; fileName: string; gameTitle: null | string; platform: PlatformName }[]
      >
    }
    on_this_day: { $get: Endpoint<{ query: { date: string } }, PickedRom[]> }
    play_together: { $get: Endpoint<NoInput, PickedRom[]> }
    rediscover: { $get: Endpoint<NoInput, PickedRom[]> }
    search: {
      $get: Endpoint<{ query: { page?: string; page_size?: string; platform?: string; query: string } }, SearchPage>
    }
    facets: { $get: Endpoint<{ query: { favorite?: string; platform?: string } }, ListFacets> }
    search_counts: { $get: Endpoint<{ query: { query: string } }, SearchCounts> }
  }
  states: {
    ':id': { $delete: Endpoint<Id, null> }
    $get: Endpoint<{ query: { rom: string; type: 'auto' | 'manual' } }, State[]>
    $post: Endpoint<
      {
        form: {
          clientId?: string
          core: string
          /** The emulator options that decide the machine it was made on, as JSON */
          coreOptions?: string
          disc?: string
          rom: string
          savedAgo?: string
          state: Blob
          thumbnail: Blob
          type: 'auto' | 'manual'
        }
      },
      State
    >
  }
  users: {
    ':id': {
      $delete: Endpoint<Id, { success: true }>
      $patch: Endpoint<Id & { form: { role?: string; username?: string } }, User>
      avatar: { $delete: Endpoint<Id, { success: true }> }
      password: { $put: Endpoint<Id & { form: { new_password: string } }, { success: true }> }
      stats: { $get: Endpoint<Id, AccountStats> }
    }
    $get: Endpoint<NoInput, Account[]>
    $post: Endpoint<{ form: { password?: string; role?: string; username: string } }, User>
    current: {
      avatar: { $delete: Endpoint<NoInput, User>; $post: Endpoint<{ form: { file: File } }, User> }
      delete: { $post: Endpoint<{ form: { password?: string } }, { success: true }> }
    }
  }
  sessions: {
    $get: Endpoint<NoInput, SignedInDevice[]>
    others: { $delete: Endpoint<NoInput, { ended: number }> }
  }
}
