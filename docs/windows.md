# Developing on Windows

The repo works on Windows as it does on macOS and Linux. Only the server binary's name and a few setup steps differ.

## What you need

- Node 26.5 or later (`engines`). pnpm comes through corepack, which ships with Node and reads the version pinned in
  `package.json`; there is nothing separate to install
- Go, at the version in `server/go.mod`
- Google Chrome, for the end-to-end tests: Playwright drives your installed Chrome (`channel: 'chrome'` in
  `tests/e2e/playwright.config.ts`), so no `playwright install` download is needed

Install all three with winget:

```powershell
winget install OpenJS.NodeJS     # Node 26.x
winget install GoToolchain.Go    # or extract the [zip](https://go.dev/dl/) into C:\Go and add C:\Go\bin to PATH
winget install Google.Chrome
```

Commands below are for PowerShell. If Go or corepack's cache live somewhere other than their defaults, set `GOPATH`,
`GOCACHE`, `GOMODCACHE` and `COREPACK_HOME` for the session, and put Go's `bin` folder on `PATH`.

## First run

```powershell
corepack pnpm install
corepack pnpm run setup          # types, the data folder and the migrations
node scripts/retroarch-cores.ts  # the emulators: public/cores is empty in a fresh clone, so no game starts without them
```

## Commands

| Task       | Command                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Dev server | `corepack pnpm run dev` (port 8000, the Go API on the next free port)                                                                    |
| Unit tests | `corepack pnpm run test:unit`                                                                                                            |
| Go         | `corepack pnpm run test:go`; format with `gofmt -w server`                                                                               |
| Lint       | `corepack pnpm exec vp check --fix`                                                                                                      |
| Build      | `corepack pnpm run build` (the server goes to `dist\retroassembly.exe`)                                                                  |
| Serve      | `corepack pnpm run serve`, after `setup` has made the data folder                                                                        |
| E2E        | `corepack pnpm test`, or one file: `corepack pnpm test tests/e2e/tests/account.spec.ts`                                                  |
| E2E split  | `corepack pnpm run test:parallel` (fast, skips `@state`-tagged tests) then `corepack pnpm run test:state` (state-changing tests, serial) |

## Differences from macOS and Linux

- **The server is `retroassembly.exe`.** `go build` adds no extension, and Windows won't run a file without one, so
  `build:server`, `serve` and the dev server name it for the platform (`scripts/build-server.ts`, `scripts/serve.ts`).
- **Emulators** are unpacked with Windows' own `tar.exe` (System32), which reads the 7z archive. The GNU tar that
  comes with Git can't.
- **Screenshot tests** compare against images recorded on macOS. Windows' rendering stays within the 5% allowed. If
  they fail only on Windows, record new ones with `corepack pnpm test --update-snapshots` (no `--`: pnpm passes it
  through, and Playwright ignores every option after it).
- **`nas-games`** builds only on Linux, in Docker.
