# Code style

**General**: Single quotes, no semicolons, 2-space indentation. File names: lower-kebab-case (except `Dockerfile`). Redundant comments are forbidden.

**JavaScript/TypeScript**:

- Use function declarations (`function xx() {}`) over arrow functions
- Modern ECMAScript features preferred
- Complex transforms: `es-toolkit` helpers. Simple cases: `for of`, `.map`, `.flatMap`
- **Never use** `.reduce`, `.then`, `.catch`. Use `async/await` + `attemptAsync` from `es-toolkit`
- Use luxon for date/time parsing/formatting
- Do not use type casting to supress type errors. Prefer `@ts-expect-error` with resonable comments instead.

**Go**:

- `gofmt`, and `go vet` clean
- API errors: return a `failure.New(status, message)` error; the handler answers it with `writeError`
- JSON is written as JavaScript writes it (`writeJSON`), with keys in a fixed order (`library.Object`) where the browser
  app depends on it

**React**:

- Prefer named exports. One component per file.
- `useEffect`: Only when necessary (follow React's "You Might Not Need an Effect")
- Use `clsx` for className manipulation (`import { clsx } from 'clsx'`)
- State: Jotai atoms for local state (create `atom.ts` closest to usage)
- Cleanup: `AbortController` for event listeners
- i18n: `useTranslation` or `Trans` from `react-i18next`

**Error handling**:

- Server: return `failure` errors with a status and message
- Frontend: SWR `onError` or try/catch
