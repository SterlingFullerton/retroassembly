# Commands

**Development**: `pnpm dev` (port 8000). Vite serves the browser app and builds and starts the Go server on the first
free port after it, passing `/api`, `/cdn`, `/login/oidc` and `/logout` to it; if the Go server stops, so does `pnpm dev`. Typically it's already running: check whether port 8000
is in use. Go changes need `pnpm dev` restarted.
**Build**: `pnpm build` (the browser app, then the Go server to `dist/retroassembly`, `dist\retroassembly.exe` on Windows)
**Lint**: `pnpm vp check --fix`. _DO NOT_ ignore warnings, treat them as errors.
**Type check**: It's already included in linting, so no separate command needed. _DO NOT_ run `pnpm tsc`.
**Unit tests**: `npm run test:unit` (Node's test runner, `tests/unit`)
**Go**: `node --run=test:go` (`go vet` and `go test`); format with `gofmt -w server`
**Game service**: `docker build --target test nas-games` (`gofmt`, `go vet` and `go test`; it builds only on Linux)

**E2E Testing** (Playwright):

- Run all: `pnpm test`
- Run single file: `pnpm test tests/e2e/tests/account.spec.ts`
- Run by name: `pnpm test -- --grep "log in"`
- Dev mode with UI: `pnpm dev:test -- --headed --ui`

**Database migrations** (Drizzle):

- Generate: `drizzle-kit generate`
- Apply: The Go server applies them when it starts, keeping Drizzle's record of them

**On Windows**: see [Developing on Windows](../windows.md).
