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
import {
  getDolphinFrameAttributes,
  getDolphinGameName,
  getDolphinStartOptions,
  getDolphinVolume,
} from '#@/emulator/dolphin/launch.ts'
import { isDolphinSavePath, packDolphinSaves, unpackDolphinSaves } from '#@/emulator/dolphin/saves.ts'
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
function createFakePlayer({ unsupported = [] as string[] } = {}) {
  const listeners = new Map<string, Set<(detail: unknown) => void>>()
  const calls: string[] = []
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
    loadState: () => {
      calls.push('loadState')
      return Promise.resolve('loading')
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
    ready: () => Promise.resolve({ finished: false, protocol: 1, ready: true, running: false, unsupported }),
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
    setSpeedLimit: (on) => {
      calls.push(`setSpeedLimit ${on}`)
      return Promise.resolve(on)
    },
    setVolume: (volume) => {
      calls.push(`setVolume ${volume}`)
      return Promise.resolve(volume)
    },
    start: () => {
      calls.push('start')
      return Promise.resolve('starting')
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
    player,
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
  await it("keeps the game under its file's id, with the extension the disc image is told by", () => {
    assert.equal(getDolphinGameName('abc123', 'Super Mario Sunshine (USA).RVZ'), 'abc123.rvz')
    assert.equal(getDolphinGameName('roms/x y', 'Game.iso'), 'roms_x_y.iso')
    assert.equal(getDolphinGameName('id', 'no extension'), 'id')
    const long = getDolphinGameName('a'.repeat(300), 'Game.wbfs')
    assert.equal(long.length, 200)
    assert.ok(long.endsWith('.wbfs'))
    assert.match(long, /^[^/\\]{1,200}$/u)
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
    assert.deepEqual(options.game, { name: 'f1.wbfs', url: 'https://games.example/api/v1/files/f1' })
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
    const crashes: string[] = []
    let removed = 0
    const game = new DolphinGame(fake.player, () => (removed += 1), { onCrash: (message) => crashes.push(message) })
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
      onCrash: (message) => crashes.push(message),
    })
    const running = crashed.start(startOptions)
    await delay(0)
    crashing.emit('running', { gameId: 'RMGE01' })
    await running
    crashing.emit('error', { message: 'The browser stopped the graphics for this page (WebGL context lost).' })
    assert.equal(crashed.getStatus(), 'exited')
    assert.deepEqual(crashes, ['The browser stopped the graphics for this page (WebGL context lost).'])
    await crashed.exit()
    assert.ok(!crashing.calls.includes('stop'))
    assert.deepEqual(crashing.calls.slice(-2), ['dispose', 'remove'])
  })

  await it("reports the game's download as it's fetched into the player's storage", () => {
    const fake = createFakePlayer()
    const progress: [number, number | undefined][] = []
    const game = new DolphinGame(fake.player, noop, {
      onProgress: (loaded, total) => progress.push([loaded, total]),
    })
    fake.emit('progress', { loaded: 0, phase: 'download', total: 0 })
    fake.emit('progress', { loaded: 5, phase: 'download', total: 10 })
    assert.deepEqual(progress, [
      [0, undefined],
      [5, 10],
    ])
    assert.equal(game.getStatus(), 'initial')
  })
})
