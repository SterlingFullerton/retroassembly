# Architecture patterns

**Database schema**:

- Base fields: `id` (nanoid), `createdAt`, `updatedAt`, `status`
- Soft delete: filter by `status = 1` for active records
- Delete: set `status = 0`

**API client** (`src/api/client.ts`):

```ts
import { client, parseResponse } from '#@/api/client.ts'
const data = await parseResponse(client.users.$get())
```

A new or changed route is added to `src/api/routes-types.ts` (and its data to `src/api/types.ts`) along with the Go
handler in `server/internal/web/server.go`.

**i18n** (12 languages: en, de, es, fr, it, ja, ko, pt, ru, cs, zh-cn, zh-tw):
Add key to all locale files in `src/locales/`, use `t('key')` in components. A message the server writes is also listed
in `scripts/go-shared-data.ts`; run `node scripts/go-shared-data.ts` after changing one.
