// A browser's tabs share its cookies, so once one of them signs in, out or over to another account, the others would
// carry on as an account they weren't loaded for. Each page notes the account it was loaded for where the others see
// it, and a page that sees another account's noted loads afresh
const storageKey = 'retroassembly.account'

let watched = false

/** Notes the account the page was loaded for, and reloads the page once another tab is loaded for a different one */
export function watchAccount(id: string | undefined) {
  if (watched || !('localStorage' in globalThis)) {
    return
  }
  watched = true
  const own = id ?? ''
  try {
    localStorage.setItem(storageKey, own)
  } catch {
    // Without storage the tabs can't tell each other; the server still refuses what a stale page sends
  }
  globalThis.addEventListener('storage', (event) => {
    if (event.key === storageKey && event.newValue !== null && event.newValue !== own) {
      location.reload()
    }
  })
}
