/** Whether nothing on the page has the focus, as after what had it was removed */
function focusLost() {
  const active = document.activeElement
  return !active || active === document.body || !active.isConnected
}

/**
 * Gives the focus to what `pick` finds if nothing has it: now, and again once the page has settled. Deleting something
 * removes the button that asked, and without the focus a controller's Confirm has nothing to press until a direction
 * is. The delete may end before or after its question has closed, so it's looked at more than once
 */
export function keepFocus(pick: () => HTMLElement | null | undefined) {
  function attempt() {
    if (focusLost()) {
      pick()?.focus()
    }
  }
  attempt()
  requestAnimationFrame(attempt)
  setTimeout(attempt, 350)
}
