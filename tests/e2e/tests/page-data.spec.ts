import { expect } from '@playwright/test'
import { test } from '../fixtures/user.ts'

// When a library page loads, the browser fires every page-data fetch at once. One of them answered 500 a single
// time, and no probe has reproduced it since — this keeps the endpoints honest under that same burst, and a 500
// here carries the server's own error message, so a recurrence names itself. Read-only, so it stays parallel
test('page data answers every request when they arrive at once', async ({ request, user }) => {
  const signedIn = await request.post('api/v1/auth/login', {
    form: { password: user.password, username: user.username },
  })
  expect(signedIn.ok()).toBeTruthy()
  const { session } = (await signedIn.json()) as { session: { token: string } }

  const paths = [
    'api/v1/pages/common?path=/library',
    'api/v1/pages/library',
    'api/v1/pages/library/home',
    'api/v1/pages/library/roms',
    'api/v1/pages/library/consoles',
    'api/v1/pages/library/favorites',
    'api/v1/pages/library/history',
  ]
  // home and common fire on every library page, so they get a second round in the same burst
  const burst = [...paths, ...paths.slice(0, 2)]
  const answers = await Promise.all(
    burst.map((path) => request.get(path, { headers: { Cookie: `token=${session.token}` } })),
  )

  const problems: string[] = []
  for (const [index, answer] of answers.entries()) {
    if (answer.status() !== 200) {
      const text = await answer.text()
      problems.push(`${burst[index]} answered ${answer.status()}: ${text.slice(0, 200)}`)
    }
  }
  expect(problems).toEqual([])
})
