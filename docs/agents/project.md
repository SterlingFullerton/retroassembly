# Project

Self-hosted, browser-based retro gaming platform: a Go server with SQLite and files on local disk, a React app in
the browser, and an optional game service (Go and C) that runs games on the server.

**Tech Stack**: React, React Router (SPA mode), Radix Themes, Tailwind CSS, SWR, i18next | Go (`net/http`,
modernc.org/sqlite), Drizzle for the schema and its migrations

## Key directories

- `server/` - The Go server: the API, the pages' data, the CDN cache and the background jobs (see `server/README.md`)
- `src/databases/schema.ts` - Drizzle schema, which the SQL migrations in `src/databases/migrations` are generated from
- `src/api/client.ts` - Typed API client; `src/api/routes-types.ts` lists each route and `src/api/types.ts` what it sends
- `src/pages/routes.ts` - React Router config
- `scripts/go-shared-data.ts` - What the Go server needs from the TypeScript definitions (consoles, settings, messages)
- `nas-games/` - The game service (see `nas-games/README.md`); `nas-games/api` is shared with the Go server
- `tests/unit/` - Unit tests (`*.test.ts`); `tests/e2e/tests/` - Playwright specs (`*.spec.ts`)

## Key files

- `src/constants/env.ts` - Run-time settings from environment variables
- `src/databases/schema.ts` - Database schema
- `src/api/client.ts` - Typed API client
- `server/internal/web/server.go` - The Go server's routes
- `server/internal/config/config.go` - The Go server's settings
- `vite.config.ts` - The browser app's build, and the Go server in development
