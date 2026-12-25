import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, it } from 'node:test'
import { delay, noop } from 'es-toolkit'
import { dolphinPlayer } from '#@/consoles/assets.ts'
import { consoles, resolveConsole } from '#@/consoles/registry.ts'
import type { DolphinEvents, DolphinStartOptions } from '#@/emulator/dolphin/dolphin-embed.js'
import {
  DolphinGame,
  type DolphinPlayerLike,
  DolphinStartError,
  DolphinUnsupportedError,
} from '#@/emulator/dolphin/game.ts'
import { getDolphinHostInput, getPauseButtons } from '#@/emulator/dolphin/host-input.ts'
import {
  getDolphinFrameAttributes,
  getDolphinGameName,
  getDolphinStartOptions,
  getDolphinVolume,
  parseDolphinGameName,
} from '#@/emulator/dolphin/launch.ts'
import { isDolphinSavePath, packDolphinSaves, unpackDolphinSaves } from '#@/emulator/dolphin/saves.ts'
import { describeStoredGames } from '#@/emulator/dolphin/storage.ts'
import { getDefaultWiiExtension } from '#@/emulator/dolphin/wii-extension.ts'
import { getKeyCodeFromName, getKeyNameFromCode } from '#@/pages/library/utils/keyboard.ts'
import { needsCrossOriginIsolation } from '#@/utils/isomorphic/cross-origin-isolation.ts'
import {
  dolphinPlayerFiles,
  dolphinPlayerFolder,
  getDolphinPlayerContentType,
  getDolphinPlayerHeaders,
  getDolphinPlayerUrl,
} from '#@/utils/isomorphic/dolphin-player.ts'
import { isBundledCore, isFrameCore } from '#@/utils/isomorphic/emulator-files.ts'
import { readDolphinPlayer } from '../../scripts/dolphin-player.ts'

const coresDir = path.join('src', 'assets', 'cores')

function bytes(text: string) {
  return new TextEncoder().encode(text).buffer
}

/** A stand-in for the player: it answers each command as told, and sends events when the test says */
function createFakePlayer({ startFails = [] as string[], stored = [] as string[], unsupported = [] as string[] } = {}) {
  const listeners = new Map<string, Set<(detail: unknown) => void>>()
  const calls: string[] = []
  // What each start was given, as the player took it
  const starts: DolphinStartOptions[] = []
  const games = new Set(stored)
  const failures = [...startFails]
  let screenshotWaits = false
  const player: DolphinPlayerLike = {
    dispose: () => calls.push('dispose'),
    getSaves: () => {
      calls.push('getSaves')
      return Promise.resolve({
        files: [{ data: bytes('card'), path: 'GC/USA/Card A/01-GALE-SuperSmashBros.gci' }],
        gameId: 'GALE01',
      })
    },
    listGames: () => {
      calls.push('listGames')
      return Promise.resolve({
        games: [...games].map((name) => ({ name, size: 1, stored: 0 })),
        quota: 100,
        usage: 100,
      })
    },
    loadState: () => {
      calls.push('loadState')
      return Promise.resolve('loaded')
    },
    on(event, listener) {
      const set = listeners.get(event) ?? new Set()
      listeners.set(event, set)
      set.add(listener as (detail: unknown) => void)
      return () => set.delete(listener as (detail: unknown) => void)
    },
    pause: () => {
      calls.push('pause')
      return Promise.resolve('paused')
    },
    ready: () => Promise.resolve({ finished: false, protocol: 2, ready: true, running: false, unsupported }),
    removeGame: (name) => {
      calls.push(`removeGame ${name}`)
      return Promise.resolve(games.delete(name))
    },
    resume: () => {
      calls.push('resume')
      return Promise.resolve('resumed')
    },
    saveState: () => {
      calls.push('saveState')
      return Promise.resolve(bytes('state'))
    },
    screenshot: async () => {
      calls.push('screenshot')
      if (screenshotWaits) {
        await new Promise(noop)
      }
      return new Blob(['png'])
    },
    setHostInput: (input) => {
      calls.push(`setHostInput ${JSON.stringify(input)}`)
      return Promise.resolve('set')
    },
    setSpeedLimit: (on) => {
      calls.push(`setSpeedLimit ${on}`)
      return Promise.resolve(on)
    },
    setVolume: (volume) => {
      calls.push(`setVolume ${volume}`)
      return Promise.resolve(volume)
    },
    start: (options) => {
      calls.push('start')
      // Handed over, as postMessage transfers them: the buffers given are emptied
      starts.push(structuredClone(options))
      if (options.state) {
        structuredClone(options.state, { transfer: [options.state] })
      }
      const failure = failures.shift()
      return failure ? Promise.reject(new Error(failure)) : Promise.resolve('starting')
    },
    stop: () => {
      calls.push('stop')
      return Promise.resolve('stopped')
    },
  }
  function emit<E extends keyof DolphinEvents>(event: E, detail: DolphinEvents[E]) {
    for (const listener of listeners.get(event) ?? []) {
      listener(detail)
    }
  }
  return {
    calls,
    emit,
    games,
    player,
    starts,
    waitForScreenshots() {
      screenshotWaits = true
    },
  }
}

const startOptions: DolphinStartOptions = { game: { url: 'https://games.example/api/v1/files/a' } }

await describe('the Dolphin web player', async () => {
  await it('ships the zip src/consoles/assets.ts names, listed in SHA256SUMS, with every file of the player', async () => {
    const zip = await readFile(path.join(coresDir, 'dolphin_player.zip'))
    const sum = createHash('sha256').update(zip).digest('hex')
    assert.equal(sum, dolphinPlayer.sha256)
    const sums = await readFile(path.join(coresDir, 'SHA256SUMS'), 'utf8')
    assert.match(sums, new RegExp(`^${sum}  dolphin_player\\.zip$`, 'mu'))
    assert.match(dolphinPlayer.commit, /^[0-9a-f]{40}$/u)
    const files = await readDolphinPlayer()
    assert.deepEqual(new Set(files.keys()), new Set(dolphinPlayerFiles))
  })

  await it("keeps the app's copy of the player's module the same as the player's own", async () => {
    const files = await readDolphinPlayer()
    const own = await readFile(path.join('src', 'emulator', 'dolphin', 'dolphin-embed.js'))
    assert.ok(own.equals(Buffer.from(files.get('dolphin-embed.js') ?? [])), 'src/emulator/dolphin/dolphin-embed.js')
  })

  await it("is served from a folder named after the zip's fingerprint, isolated, and framed only by the app", () => {
    assert.equal(dolphinPlayerFolder, `/dolphin/${dolphinPlayer.sha256.slice(0, 16)}/`)
    assert.deepEqual(getDolphinPlayerHeaders('index.html'), {
      'Content-Security-Policy': "frame-ancestors 'self'",
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    assert.equal(getDolphinPlayerHeaders('dolphin-emu-nogui.wasm')['Content-Security-Policy'], undefined)
    assert.equal(getDolphinPlayerContentType('dolphin-emu-nogui.wasm'), 'application/wasm')
    assert.equal(getDolphinPlayerContentType('index.html'), 'text/html; charset=UTF-8')
    assert.equal(getDolphinPlayerContentType('dolphin-emu-nogui.data'), 'application/octet-stream')
  })

  await it('is framed as an embedded player that takes commands from the page only, with what it needs allowed', () => {
    const origin = 'https://games.example'
    const url = new URL(getDolphinPlayerUrl(origin))
    assert.equal(url.origin, origin)
    assert.equal(url.pathname, `${dolphinPlayerFolder}index.html`)
    assert.ok(url.searchParams.has('embed'))
    assert.deepEqual(url.searchParams.getAll('host'), [origin])
    const attributes = getDolphinFrameAttributes(origin)
    assert.equal(attributes.src, url.href)
    assert.deepEqual(
      new Set(attributes.allow.split('; ')),
      new Set(['autoplay', 'cross-origin-isolated', 'fullscreen', 'gamepad']),
    )
  })
})

await describe('GameCube and Wii', async () => {
  await it('are played by Dolphin, in a frame, on pages that are cross-origin isolated', () => {
    for (const platform of ['gc', 'wii'] as const) {
      assert.deepEqual(consoles[platform].cores, ['dolphin'])
      assert.ok(isFrameCore('dolphin'))
      assert.ok(!isBundledCore('dolphin'))
      assert.equal(resolveConsole(platform, 'dolphin').saveFileType, 'zip')
      assert.ok(needsCrossOriginIsolation(`/library/platform/${platform}/rom/Game.rvz`))
      assert.ok(needsCrossOriginIsolation(`/library/settings/consoles/${platform}`))
      for (const extension of ['.iso', '.rvz', '.gcz', '.ciso']) {
        assert.ok(consoles[platform].fileExtensions.includes(extension as never), `${platform} ${extension}`)
      }
    }
    assert.ok(consoles.wii.fileExtensions.includes('.wbfs'))
    assert.ok(!isFrameCore('mgba'))
  })
})

await describe("starting a game in Dolphin's player", async () => {
  await it("keeps the game under its title and its file's id, with the extension the disc image is told by", () => {
    assert.equal(
      getDolphinGameName('abc123', 'Super Mario Sunshine (USA).RVZ'),
      'Super Mario Sunshine (USA) ~abc123.rvz',
    )
    assert.equal(getDolphinGameName('roms/x y', 'A/B~C.iso'), 'A B C ~roms_x_y.iso')
    assert.equal(getDolphinGameName('id', ''), 'id')
    const long = getDolphinGameName('a'.repeat(300), `${'Long '.repeat(80)}.wbfs`)
    assert.ok(long.length <= 200)
    assert.ok(long.endsWith(`~${'a'.repeat(64)}.wbfs`))
    assert.match(long, /^[^/\\]{1,200}$/u)
    assert.deepEqual(parseDolphinGameName('Super Mario Sunshine (USA) ~abc123.rvz'), {
      fileId: 'abc123',
      title: 'Super Mario Sunshine (USA)',
    })
    assert.deepEqual(parseDolphinGameName('id.iso'), { fileId: 'id', title: 'id' })
    assert.equal(parseDolphinGameName('kept by hand: game.iso'), undefined)
  })

  await it('lists the discs the player keeps by title, the newest first among equals', () => {
    const listed = describeStoredGames([
      { name: 'Zelda ~z1.iso', size: 3, stored: 1 },
      { name: 'Mario ~m1.rvz', size: 1, stored: 1 },
      { name: 'Mario ~m2.rvz', size: 2, stored: 5 },
      { name: 'other name.iso', size: 4, stored: 0 },
    ])
    assert.deepEqual(
      listed.map(({ fileId, title }) => [title, fileId]),
      [
        ['Mario', 'm2'],
        ['Mario', 'm1'],
        ['other name.iso', undefined],
        ['Zelda', 'z1'],
      ],
    )
  })

  await it('has the frame send the page its pause key and buttons rather than the game', () => {
    const mapping = { input_player1_l3_btn: '10', input_player1_select_btn: '8', input_player1_start_btn: '9' }
    assert.deepEqual(getPauseButtons('Select + Start', mapping), [8, 9])
    assert.equal(getPauseButtons('L3', mapping), 10)
    assert.equal(getPauseButtons('Select + R3', mapping), undefined)
    assert.equal(getPauseButtons('', mapping), undefined)
    assert.equal(getPauseButtons('L3', { input_player1_l3_btn: '' }), undefined)
    assert.deepEqual(getDolphinHostInput({ buttons: [8, 9], keyCode: 'Escape' }), {
      buttons: [[8, 9]],
      keys: ['Escape'],
    })
    assert.deepEqual(getDolphinHostInput({}), { buttons: [], keys: [] })
    for (const [name, code] of [
      ['escape', 'Escape'],
      ['a', 'KeyA'],
      ['num1', 'Digit1'],
      ['f12', 'F12'],
      ['keypad4', 'Numpad4'],
      ['rshift', 'ShiftRight'],
    ]) {
      assert.equal(getKeyCodeFromName(name), code)
      assert.equal(getKeyNameFromCode(code), name)
    }
    assert.equal(getKeyCodeFromName('nothing'), undefined)
  })

  await it('starts it with its own save and the snapshot to continue from, at the volume set', () => {
    const state = new Uint8Array([1, 2, 3])
    const saves = [{ data: bytes('save'), path: 'Wii/title/00010000/524d4745/data/banner.bin' }]
    const options = getDolphinStartOptions({
      fileId: 'f1',
      fileName: 'Galaxy.wbfs',
      gameUrl: 'https://games.example/api/v1/files/f1',
      saves,
      state,
      volume: { level: 64.4, muted: false },
    })
    assert.deepEqual(options.game, { name: 'Galaxy ~f1.wbfs', url: 'https://games.example/api/v1/files/f1' })
    assert.equal(options.saves, saves)
    assert.deepEqual(options.settings, { speedLimit: true, volume: 64 })
    assert.ok(options.state instanceof ArrayBuffer)
    assert.deepEqual([...new Uint8Array(options.state)], [1, 2, 3])
    // Its own buffer, handed over to the player, so the page's copy isn't emptied
    assert.notEqual(options.state, state.buffer)

    const plain = getDolphinStartOptions({
      fileId: 'f1',
      fileName: 'Galaxy.iso',
      gameUrl: 'u',
      saves: [],
      volume: { level: 80, muted: true },
    })
    assert.equal(plain.saves, undefined)
    assert.equal(plain.state, undefined)
    assert.equal(plain.settings?.volume, 0)
    assert.equal(getDolphinVolume({ level: 140, muted: false }), 100)
  })
})

await describe("a Wii game's Wii Remote", async () => {
  await it('has a Nunchuk plugged in, but for Wii Sports, known by its game id or before its first start by its title', () => {
    assert.equal(getDefaultWiiExtension({ gameId: 'RMGE01' }), 'nunchuk')
    assert.equal(getDefaultWiiExtension({ gameId: 'RSPE01' }), 'none')
    assert.equal(getDefaultWiiExtension({ gameId: 'rspp01', title: 'Anything' }), 'none')
    assert.equal(getDefaultWiiExtension({ title: 'Wii Sports (USA) (Rev 1)' }), 'none')
    assert.equal(getDefaultWiiExtension({ title: 'Wii Sports Resort (Europe)' }), 'nunchuk')
    assert.equal(getDefaultWiiExtension({ title: 'Super Mario Galaxy' }), 'nunchuk')
    assert.equal(getDefaultWiiExtension({}), 'nunchuk')
  })

  await it('is given to the player at the start, and a GameCube game is told nothing of one', () => {
    const wii = getDolphinStartOptions({
      fileId: 'w',
      fileName: 'Wii Sports.wbfs',
      gameUrl: 'u',
      volume: { level: 50, muted: false },
      wiimoteExtension: 'none',
    })
    assert.equal(wii.settings?.wiimoteExtension, 'none')
    const gameCube = getDolphinStartOptions({
      fileId: 'g',
      fileName: 'G.iso',
      gameUrl: 'u',
      volume: { level: 50, muted: false },
    })
    assert.ok(!('wiimoteExtension' in (gameCube.settings ?? {})))
  })
})

await describe("a GameCube or Wii game's own save", async () => {
  await it('is kept as one zip, the same bytes for the same files, and given back as the files', async () => {
    const files = [
      { data: bytes('one'), path: 'Wii/title/00010000/524d4745/data/save.bin' },
      { data: bytes('two'), path: 'GC/USA/Card A/01-GALE-SuperSmashBros.gci' },
    ]
    const zip = packDolphinSaves(files)
    assert.ok(zip)
    assert.deepEqual(packDolphinSaves(files.toReversed()), zip)
    const back = await unpackDolphinSaves(zip)
    assert.deepEqual(
      back.map(({ data, path }) => [path, new TextDecoder().decode(data)]).toSorted(([a], [b]) => a.localeCompare(b)),
      [
        ['GC/USA/Card A/01-GALE-SuperSmashBros.gci', 'two'],
        ['Wii/title/00010000/524d4745/data/save.bin', 'one'],
      ],
    )
    for (const { data } of back) {
      assert.ok(data instanceof ArrayBuffer)
    }
  })

  await it("takes only the paths the player writes: a Wii title's data or a memory card's folder", () => {
    assert.ok(isDolphinSavePath('GC/EUR/Card A/8P-GZLP-gczelda2.gci'))
    assert.ok(isDolphinSavePath('Wii/title/00010000/524d4745/data/x'))
    assert.ok(!isDolphinSavePath('Wii/shared2/sys/SYSCONF'))
    assert.ok(!isDolphinSavePath('GC/../Config/Dolphin.ini'))
    assert.ok(!isDolphinSavePath('/GC/USA/x.gci'))
    assert.ok(!isDolphinSavePath('Config/Dolphin.ini'))
    assert.ok(!isDolphinSavePath('GC'))
    assert.equal(packDolphinSaves([{ data: bytes('x'), path: 'Config/GFX.ini' }]), undefined)
    assert.equal(packDolphinSaves([]), undefined)
  })
})

await describe('a game in the Dolphin player', async () => {
  await it("starts once the player is ready, and runs once the player says the game's running", async () => {
    const fake = createFakePlayer()
    const game = new DolphinGame(fake.player, () => fake.calls.push('remove'))
    assert.equal(game.getStatus(), 'initial')
    const starting = game.start(startOptions)
    await delay(0)
    assert.equal(game.getStatus(), 'starting')
    fake.emit('running', { gameId: 'GALE01' })
    assert.equal(await starting, 'GALE01')
    assert.equal(game.getStatus(), 'running')
    assert.ok(game.isStarted())
  })

  await it("says what the browser lacks, and doesn't start", async () => {
    const fake = createFakePlayer({ unsupported: ['WebAssembly JSPI'] })
    const game = new DolphinGame(fake.player, noop)
    await assert.rejects(game.start(startOptions), (error) => {
      assert.ok(error instanceof DolphinUnsupportedError)
      assert.deepEqual(error.missing, ['WebAssembly JSPI'])
      return true
    })
    assert.ok(!fake.calls.includes('start'))
  })

  await it('fails to start when Dolphin stops or crashes before the game runs', async () => {
    for (const fail of ['error', 'stopped'] as const) {
      const fake = createFakePlayer()
      const game = new DolphinGame(fake.player, noop)
      const starting = game.start(startOptions)
      await delay(0)
      if (fail === 'error') {
        fake.emit('error', { message: 'Dolphin crashed: abort' })
      } else {
        fake.emit('stopped', { code: 1 })
      }
      await assert.rejects(starting, DolphinStartError)
      assert.equal(game.getStatus(), 'initial')
    }
  })

  await it('pauses and resumes, takes and loads snapshots, and reads its own save', async () => {
    const fake = createFakePlayer()
    const game = new DolphinGame(fake.player, noop)
    await assert.rejects(game.saveState())
    const starting = game.start(startOptions)
    await delay(0)
    fake.emit('running', { gameId: 'GALE01' })
    await starting
    await game.pause()
    assert.equal(game.getStatus(), 'paused')
    await game.pause()
    await game.resume()
    assert.equal(game.getStatus(), 'running')
    assert.deepEqual(
      fake.calls.filter((call) => call === 'pause' || call === 'resume'),
      ['pause', 'resume'],
    )
    assert.equal(new TextDecoder().decode(await game.saveState()), 'state')
    await game.loadState(new Uint8Array([1]))
    const [save] = await game.getSaves()
    assert.equal(save.path, 'GC/USA/Card A/01-GALE-SuperSmashBros.gci')
    await game.setVolume(120)
    await game.setSpeedLimit(false)
    assert.ok(fake.calls.includes('setVolume 100'))
    assert.ok(fake.calls.includes('setSpeedLimit false'))
  })

  await it("gives up on a picture when no frame comes, as while it's paused", async () => {
    const fake = createFakePlayer()
    const game = new DolphinGame(fake.player, noop)
    assert.equal(await game.screenshot(), undefined)
    const starting = game.start(startOptions)
    await delay(0)
    fake.emit('running', { gameId: 'GALE01' })
    await starting
    assert.ok(await game.screenshot())
    fake.waitForScreenshots()
    assert.equal(await game.screenshot(20), undefined)
  })

  await it('stops Dolphin and takes its frame away once on exit; a game that crashed is only taken away', async () => {
    const fake = createFakePlayer()
    const crashes: DolphinStartError[] = []
    let removed = 0
    const game = new DolphinGame(fake.player, () => (removed += 1), { onCrash: (error) => crashes.push(error) })
    const starting = game.start(startOptions)
    await delay(0)
    fake.emit('running', { gameId: 'GALE01' })
    await starting
    await game.exit()
    await game.exit()
    assert.equal(removed, 1)
    assert.deepEqual(
      fake.calls.filter((call) => call === 'stop' || call === 'dispose'),
      ['stop', 'dispose'],
    )
    // Its own stop isn't a crash
    fake.emit('stopped', { code: 0 })
    assert.equal(crashes.length, 0)

    const crashing = createFakePlayer()
    const crashed = new DolphinGame(crashing.player, () => crashing.calls.push('remove'), {
      onCrash: (error) => crashes.push(error),
    })
    const running = crashed.start(startOptions)
    await delay(0)
    crashing.emit('running', { gameId: 'RMGE01' })
    await running
    crashing.emit('error', { message: 'The browser stopped the graphics for this page (WebGL context lost).' })
    assert.equal(crashed.getStatus(), 'exited')
    assert.deepEqual(
      crashes.map(({ boot, message }) => [message, boot]),
      [['The browser stopped the graphics for this page (WebGL context lost).', false]],
    )
    await crashed.exit()
    assert.ok(!crashing.calls.includes('stop'))
    assert.deepEqual(crashing.calls.slice(-2), ['dispose', 'remove'])
  })

  await it("reports the player's own download apart from the game's", () => {
    const fake = createFakePlayer()
    const progress: [string, number, number | undefined][] = []
    const game = new DolphinGame(fake.player, noop, {
      onProgress: (what, loaded, total) => progress.push([what, loaded, total]),
    })
    fake.emit('progress', { loaded: 100, phase: 'player', total: 0 })
    fake.emit('progress', { loaded: 0, phase: 'download', total: 0 })
    fake.emit('progress', { loaded: 5, phase: 'download', total: 10 })
    assert.deepEqual(progress, [
      ['player', 100, undefined],
      ['game', 0, undefined],
      ['game', 5, 10],
    ])
    assert.equal(game.getStatus(), 'initial')
  })

  await it("fails a boot that ends before the game's first picture, with Dolphin's log, and forgets the file", async () => {
    const fake = createFakePlayer({ stored: ['Broken Game (USA) ~b1.iso', 'Kept ~k1.rvz'] })
    const game = new DolphinGame(fake.player, noop)
    const starting = game.start({ game: { name: 'Broken Game (USA) ~b1.iso', url: 'u' } })
    await delay(0)
    fake.emit('error', { log: ['Unknown disc'], message: 'The game could not be started', phase: 'boot' })
    fake.emit('stopped', { code: 1 })
    await assert.rejects(starting, (error) => {
      assert.ok(error instanceof DolphinStartError)
      assert.ok(error.boot)
      assert.deepEqual(error.log, ['Unknown disc'])
      return true
    })
    // Removed once Dolphin had stopped; the other kept disc stays
    assert.deepEqual([...fake.games], ['Kept ~k1.rvz'])
  })

  await it('says a start is slow only while it starts, and whether its snapshot loaded', async () => {
    const fake = createFakePlayer()
    const said: string[] = []
    const game = new DolphinGame(fake.player, noop, {
      onInput: (input) => said.push(`input ${JSON.stringify(input)}`),
      onStalled: (seconds) => said.push(`stalled ${seconds}`),
      onStateLoaded: (ok) => said.push(`stateLoaded ${ok}`),
    })
    const starting = game.start(startOptions)
    await delay(0)
    fake.emit('stalled', { log: [], seconds: 30 })
    fake.emit('stateLoaded', { ok: false })
    fake.emit('running', { gameId: 'GALE01' })
    await starting
    fake.emit('stalled', { log: [], seconds: 30 })
    await game.setHostInput({ buttons: [[8, 9]], keys: ['Escape'] })
    fake.emit('input', { key: 'Escape' })
    assert.deepEqual(said, ['stalled 30', 'stateLoaded false', 'input {"key":"Escape"}'])
    assert.ok(fake.calls.includes('setHostInput {"buttons":[[8,9]],"keys":["Escape"]}'))
  })

  await it('makes room for the game when the storage is full, removing the other discs, and starts again', async () => {
    const fake = createFakePlayer({
      startFails: ['Game ~a.iso could not be stored: QuotaExceededError'],
      stored: ['Game ~a.iso', 'Other ~b.rvz', 'Third ~c.iso'],
    })
    const freed: string[][] = []
    const game = new DolphinGame(fake.player, noop, { onStorageFreed: (removed) => freed.push(removed) })
    const state = new Uint8Array([7, 7]).buffer
    const starting = game.start({ game: { name: 'Game ~a.iso', url: 'u' }, state })
    await delay(0)
    fake.emit('running', { gameId: 'GALE01' })
    await starting
    assert.deepEqual(freed, [['Other ~b.rvz', 'Third ~c.iso']])
    assert.deepEqual([...fake.games], ['Game ~a.iso'])
    // Each start was given the snapshot whole: the first one's copy was handed over, not the page's
    assert.equal(fake.starts.length, 2)
    for (const { state: given } of fake.starts) {
      assert.deepEqual([...new Uint8Array(given ?? new ArrayBuffer(0))], [7, 7])
    }
    assert.equal(state.byteLength, 2)
  })

  await it('fails at once for other reasons the player gives', async () => {
    const fake = createFakePlayer({ startFails: ['start: game.url is missing'], stored: ['Other ~b.rvz'] })
    const game = new DolphinGame(fake.player, noop)
    await assert.rejects(game.start(startOptions), /game\.url/u)
    assert.ok(!fake.calls.includes('listGames'))
    assert.equal(game.getStatus(), 'initial')
  })
})
