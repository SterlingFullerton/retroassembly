# Windows development

Verified on Windows (x64) with Node 24.16.0, Go 1.27 and pnpm 12.11.2 (via corepack), 2026-12-09: unit tests, Go
tests, lint, build, the dev server, and the full e2e suite (18 tests) all pass. The repo itself is cross-platform:
the only Windows-specific parts are the server binary's name and the emulator cores (notes at the end).

## Environment

The toolchain lives under `C:\dev\retroassembly`: Go in `go\`, corepack's cache in `node\`, the module and build caches
in `gopath\` and `go-build\`. In each PowerShell session (adjust the paths if yours differ):

```powershell
$env:COREPACK_HOME = "C:\dev\retroassembly\node"
$env:GOPATH        = "C:\dev\retroassembly\gopath"
$env:GOCACHE       = "C:\dev\retroassembly\go-build"
$env:GOMODCACHE    = "C:\dev\retroassembly\gopath\pkg\mod"
$env:PATH          = "C:\dev\retroassembly\go\bin;$env:PATH"
```

`engines` asks for Node ≥ 26.5.0 (what CI uses), so pnpm warns about the version. Everything below is verified on
24.16.0, which meets the dependencies' actual requirements; install Node 26 for exact CI parity.

## First run

```powershell
corepack pnpm install
corepack pnpm run setup   # typegen, the data directory, and the migrations
```

## Commands (all verified on Windows)

**Install**: `corepack pnpm install`

**Unit tests**: `corepack pnpm run test:unit` (487 tests, Node's test runner)

**Go**: `corepack pnpm run test:go` (`go vet` and `go test`); format with `gofmt -w server`

**Lint**: `corepack pnpm run lint` (`vp check`, includes type checking); fix with `corepack pnpm exec vp check --fix`

**Build**: `corepack pnpm run build` — the browser app, then the server to `dist\retroassembly.exe`

**Serve**: `corepack pnpm run serve` (or `start`) — the data directory must exist first (`pnpm setup`)

**Dev**: `corepack pnpm run dev` — port 8000, the Go API on the next free port; the browser doesn't open by default

**E2E**: `corepack pnpm test` — builds and serves the app itself (see `tests/e2e/playwright.config.ts`), needs Chrome
(`channel: 'chrome'`); a single file works the same way: `corepack pnpm test tests/e2e/tests/account.spec.ts`

## Windows notes

1. **The server binary is `dist\retroassembly.exe`.** `go build` doesn't append `.exe`, and neither a shell nor Node's
   `spawn` will run an extensionless file (spawn appends `.exe` while searching for the program). So `build:server`
   and `serve` go through `scripts/build-server.ts` and `scripts/serve.ts`, which pick the right name per platform.
   macOS and Linux are unchanged: `dist/retroassembly`.
2. **Screenshots**: `gameplay.spec.ts` compares against baselines recorded on macOS/Linux, and the snapshot paths
   have no platform segment. They passed in verification — Windows' rendering stays within the config's 5%
   `maxDiffPixelRatio` — but if they ever fail only on Windows, regenerate them with
   `corepack pnpm test -- --update-snapshots`.
3. **Emulator cores**: a fresh clone has an empty `public/cores`, so no game starts — and the gameplay e2e tests
   fail — until `node scripts/retroarch-cores.ts` fetches them. That works on Windows too (it uses the bsdtar that
   ships as System32's `tar.exe`); this machine already has the 28 emulators packed, and `public/cores` is
   gitignored, so it's a one-time step per clone.
4. **`nas-games`** builds only on Linux (Docker); none of the above affects it.
