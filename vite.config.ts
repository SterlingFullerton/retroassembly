import { once } from 'node:events'
import type { ServerResponse } from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { createConfig } from '@arianrhodsandlot/vite-plus-config'
import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import { attemptAsync } from 'es-toolkit'
import { defaults, noop } from 'es-toolkit/compat'
import { $, execa, type ResultPromise } from 'execa'
import fs from 'fs-extra'
import { DateTime } from 'luxon'
import devtoolsJson from 'vite-plugin-devtools-json'
import { defineConfig, type Plugin, type UserConfig } from 'vite-plus'
import { readDolphinPlayer } from './scripts/dolphin-player.ts'
import { logServerInfo } from './scripts/utils.ts'
import { getDirectories, getSetting } from './src/constants/env.ts'
import {
  crossOriginIsolationHeaders,
  isSentCrossOriginIsolated,
} from './src/utils/isomorphic/cross-origin-isolation.ts'
import {
  dolphinPlayerFolder,
  getDolphinPlayerContentType,
  getDolphinPlayerHeaders,
} from './src/utils/isomorphic/dolphin-player.ts'

defaults(process.env, {
  RETROASSEMBLY_BUILD_TIME_VITE_BUILD_TIME: DateTime.now().setZone('utc').toISO(),
  RETROASSEMBLY_BUILD_TIME_VITE_VERSION: await getVersion(),
})

async function isPortFree(port: number) {
  const server = net.createServer()
  server.listen(port, '0.0.0.0')
  // once() rejects when the server emits an error instead, as when the port is taken
  const [error] = await attemptAsync(() => once(server, 'listening'))
  if (error) {
    return false
  }
  server.close()
  await once(server, 'close')
  return true
}

async function freePort(from: number) {
  for (let port = from; port < from + 100; port += 1) {
    if (await isPortFree(port)) {
      return port
    }
  }
  throw new Error(`No free port from ${from} to ${from + 99} for the Go server`)
}

// Without the API nothing works, so development stops with it rather than answering every request with an error
async function stopWithApi(api: ResultPromise, stopping: { current: boolean }) {
  const { exitCode, signal } = await api
  if (!stopping.current) {
    console.error(`The Go server stopped (${exitCode ?? signal}), so the dev server is stopping too`)
    process.exit(1)
  }
}

async function getVersion() {
  return (await getGitDescription()) ?? ''
}

async function getGitDescription() {
  try {
    const {
      stdout: [revision],
    } = await $({ lines: true })`git describe --tags`
    return revision
  } catch {}
}

/**
 * Sends the pages that need cross-origin isolation with its headers, as the Go server does in production (see its
 * isolation): the PSP's page, its settings and its games' pages. Without them the PSP's emulator can't start on the dev server
 */
function isolation() {
  const plugin: Plugin = {
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = (request.url ?? '').split('?')[0]
        // Linked games are always offered on the dev server (see getConsoleOrigins)
        if (isSentCrossOriginIsolated(decodeURI(pathname), true)) {
          for (const [name, value] of Object.entries(crossOriginIsolationHeaders)) {
            response.setHeader(name, value)
          }
        }
        next()
      })
    },
    name: 'retroassembly-isolation',
  }
  return plugin
}

/**
 * Answers a linked DS console's page as the Go server does in production (see server/internal/web/console_frame.go),
 * from the same file: with Origin-Agent-Cluster, and shown in a frame by any page
 */
function consoleFrame() {
  const page = path.resolve('server', 'internal', 'web', 'console_frame.html')
  const plugin: Plugin = {
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if ((request.url ?? '').split('?')[0] !== '/console-frame') {
          next()
          return
        }
        response.setHeader('Cache-Control', 'no-cache')
        response.setHeader('Content-Type', 'text/html; charset=UTF-8')
        response.setHeader('Origin-Agent-Cluster', '?1')
        response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
        response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
        // Any: the dev server is reached at [::1] as well, which frame-ancestors can't name
        response.setHeader('Content-Security-Policy', 'frame-ancestors *')
        response.end(fs.readFileSync(page))
      })
    },
    name: 'retroassembly-console-frame',
  }
  return plugin
}

/**
 * The Dolphin web player's files, from its zip in src/assets/cores: answered by the dev server, and written into the
 * build, in the folder named after the zip's fingerprint (see utils/isomorphic/dolphin-player.ts), with the headers the
 * Go server sends them with in production
 */
function dolphinPlayer() {
  let files: ReturnType<typeof readDolphinPlayer> | undefined
  function load() {
    files ??= readDolphinPlayer()
    return files
  }
  async function serve(file: string, response: ServerResponse) {
    const player = await load()
    const content = player.get(file)
    if (!content) {
      response.statusCode = 404
      response.end()
      return
    }
    response.setHeader('Cache-Control', 'no-cache')
    response.setHeader('Content-Type', getDolphinPlayerContentType(file))
    for (const [name, value] of Object.entries(getDolphinPlayerHeaders(file))) {
      response.setHeader(name, value)
    }
    response.end(content)
  }
  const plugin: Plugin = {
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = (request.url ?? '').split('?')[0]
        if (!pathname.startsWith(dolphinPlayerFolder)) {
          next()
          return
        }
        ;(async () => {
          try {
            await serve(pathname.slice(dolphinPlayerFolder.length), response)
          } catch (error) {
            next(error)
          }
        })()
      })
    },
    async generateBundle() {
      if (this.environment.name !== 'client') {
        return
      }
      for (const [file, source] of await load()) {
        this.emitFile({ fileName: `${dolphinPlayerFolder.slice(1)}${file}`, source, type: 'asset' })
      }
    },
    name: 'retroassembly-dolphin-player',
  }
  return plugin
}

function serverInfo() {
  const plugin: Plugin = {
    configureServer(server) {
      const { httpServer } = server
      server.printUrls = noop
      server.bindCLIShortcuts = noop
      server.config.logger.info = noop
      httpServer?.on('listening', () => {
        const address = httpServer?.address()
        if (address && typeof address === 'object') {
          logServerInfo('localhost', address.port, true)
        }
      })
    },
    name: 'log-server-info',
  }
  return plugin
}

export default defineConfig(async (env) => {
  const envPort = getSetting('PORT')
  const port = envPort ? Math.trunc(Number(envPort)) || 8000 : 8000
  const plugins = [
    tailwindcss({ optimize: false }),
    reactRouter(),
    [devtoolsJson()],
    serverInfo(),
    isolation(),
    consoleFrame(),
    dolphinPlayer(),
  ]
  const config: UserConfig = {
    build: { chunkSizeWarningLimit: 1024 },
    clearScreen: false,
    envPrefix: 'RETROASSEMBLY_BUILD_TIME_VITE_',
    // Written by tools, not by hand: drizzle-kit's snapshots in its own style, and the unit tests' recorded answers
    fmt: {
      ignorePatterns: [
        'src/databases/migrations/meta/**',
        'tests/unit/fixtures/**',
        // The stress tests: their own sources, in assembly and C, and as built, game files, one a Genesis ROM ending .md
        'benchmarks/**',
        'public/stress-tests/**',
        // The emulators' build folder (scripts/cores): others' sources as they are. Formatted, RetroArch's scripts lost
        // what Emscripten reads in them ({{{ makeSetValue(...) }}} split over lines), and its next build didn't start
        '.cores-build/**',
        // The Dolphin web player's own module, as its build ships it: a unit test checks it against the player's zip
        'src/emulator/dolphin/dolphin-embed.js',
      ],
    },
    lint: { ignorePatterns: ['src/emulator/dolphin/dolphin-embed.js'] },
    plugins: plugins as UserConfig['plugins'],
    server: {
      allowedHosts: true,
      hmr: { overlay: true },
      host: true,
      port,
      // The stress tests' sources and builds (benchmarks/) aren't the app's: building one shouldn't reload the page. Nor
      // are other checkouts of it in .claude/worktrees: a tsconfig.json changed in one reloaded every page open here
      watch: { ignored: ['**/benchmarks/**', '**/.cores-build/**', '**/.claude/worktrees/**'] },
    },
    // As modules, as they're started: a linked DS console's script is one too, loaded by its page (see consoleFrame)
    worker: { format: 'es' },
  }

  // Only for the dev server: not for the preview server React Router starts to prerender the app while it builds,
  // which loads this config in production mode, once without saying it's a preview
  if (env.command === 'serve' && !env.isPreview && env.mode !== 'production') {
    // The API is the Go server's (server/), started here on the next port, with the same settings and data folder
    const { dataDirectory, storageDirectory } = getDirectories()
    await fs.ensureDir(dataDirectory)
    await fs.ensureDir(storageDirectory)
    // React Router's dev server loads this config more than once in the same process; the server is started once, on
    // the first free port after the app's, so another server already listening there is never proxied to by mistake
    let apiPort: number | undefined = Reflect.get(globalThis, 'retroassemblyGoServerPort')
    if (!apiPort) {
      apiPort = await freePort(port + 1)
      Reflect.set(globalThis, 'retroassemblyGoServerPort', apiPort)
      // Built rather than run with `go run`, so it starts in this folder, where its defaults (the migrations, the game
      // info database, the built browser app) are
      // With a .exe extension on Windows: without one, Node won't run it (see scripts/build-server.ts)
      const binary = path.resolve(
        'node_modules',
        '.cache',
        'retroassembly',
        process.platform === 'win32' ? 'retroassembly-dev.exe' : 'retroassembly-dev',
      )
      await $({
        stderr: 'inherit',
        stdout: 'inherit',
      })`go -C server build -tags nodynamic -o ${binary} ./cmd/retroassembly`
      const api = execa(binary, {
        env: { PORT: String(apiPort) },
        reject: false,
        stderr: 'inherit',
        stdout: 'inherit',
      })
      const stopping = { current: false }
      process.once('exit', function stopApi() {
        stopping.current = true
        api.kill()
      })
      queueMicrotask(() => stopWithApi(api, stopping))
    }
    const target = `http://localhost:${apiPort}`
    config.server = {
      ...config.server,
      proxy: Object.fromEntries(['/api/', '/cdn/', '/login/oidc', '/logout'].map((prefix) => [prefix, { target }])),
    }
  }
  config.resolve = {
    alias: {
      '@entry.server.tsx': path.resolve(
        'node_modules',
        '@react-router',
        'dev',
        'dist',
        'config',
        'defaults',
        'entry.server.node.tsx',
      ),
    },
  }

  return createConfig(config)
})
