import scrollIntoView from 'smooth-scroll-into-view-if-needed'
import SpatialNavigation, { type Direction } from 'spatial-navigation-ts'

/**
 * What the arrow keys and a gamepad move between: every link, button and box on the page, so nothing that can be clicked
 * is out of their reach, except what's marked `data-sn-skip` (each game's heart and menu in a list, which its own page
 * has, so a grid takes one press a game) and what's hidden, such as the unseen box behind each checkbox
 */
export const navigableSelector =
  ':is(a[href], button, input:not([type="hidden"]), select, textarea, [role="combobox"], [tabindex]:not([tabindex="-1"]), [data-sn-enabled]):not([data-sn-skip], [disabled], [aria-hidden="true"])'

/** A box made focusable only to hold controls, such as a group of checkboxes, is passed over for the controls in it */
function holdsControls(element: HTMLElement) {
  return !element.matches('a, button, input, select, textarea') && Boolean(element.querySelector(navigableSelector))
}

export function isNavigable(element: unknown): element is HTMLElement {
  return element instanceof HTMLElement && element.matches(navigableSelector) && !holdsControls(element)
}

function isFocusable(element: unknown): element is HTMLElement {
  const focusableElements = [
    HTMLAnchorElement,
    HTMLButtonElement,
    HTMLInputElement,
    HTMLSelectElement,
    HTMLTextAreaElement,
  ]
  const focusable =
    focusableElements.some((clazz) => element instanceof clazz) ||
    (element instanceof HTMLElement && element.getAttribute('tabindex'))
  if (!focusable || !(element instanceof HTMLElement) || !element.isConnected) {
    return false
  }
  if ('disabled' in element && element.disabled) {
    return false
  }
  return true
}

export function click(element: unknown) {
  const focusable = isFocusable(element)
  if (focusable) {
    element.click()
  }
}

/**
 * Presses `element` as a controller's confirm button does: a click, except on a menu button, which opens its menu on a
 * key or a pointer and not a click. It's given Enter, as from the keyboard; this page takes no key without a code
 */
export function press(element: unknown) {
  if (isFocusable(element) && element.getAttribute('aria-haspopup') === 'menu') {
    element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }))
    return
  }
  click(element)
}

export function focus(element: unknown) {
  if (typeof element === 'string') {
    focus(document.body.querySelector(element))
    return
  }
  if (element === document.activeElement) {
    return
  }
  const focusable = isFocusable(element)
  if (focusable) {
    element.focus({ preventScroll: true })
  }
}

const dialogSelector = '[role="dialog"], [role="alertdialog"]'

/** The dialog on top, such as Settings, when one is open */
function openDialog() {
  return [...document.querySelectorAll<HTMLElement>(dialogSelector)].at(-1)
}

/** Whether a dialog is open with the focus in it (or nowhere): the keys then move in the dialog, and back closes it */
export function isInDialog() {
  const { activeElement } = document
  if (activeElement instanceof HTMLElement && activeElement.closest(dialogSelector)) {
    return true
  }
  return Boolean(openDialog()) && (!activeElement || activeElement === document.body)
}

/** Whether the focus is in an open menu or list, such as Sort's, which moves with its own keys */
export function isInMenu() {
  const { activeElement } = document
  return (
    activeElement instanceof HTMLElement &&
    Boolean(activeElement.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]'))
  )
}

/** Sends a key to the open menu, as if it were pressed: how a gamepad, or a remapped key, works a menu */
export function pressInMenu(key: string) {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }))
}

/**
 * Whether the arrow keys on this control are for moving around, rather than for the control itself. Controls that take
 * the arrows (a menu button opens its menu, a group of checkboxes, tabs or options steps through them in reading order)
 * don't get them, so up is always up; a slider keeps left and right, to change it
 */
export function isArrowForMoving(element: unknown, key: string) {
  if (!(element instanceof HTMLElement) || isInMenu() || element.closest('.game-overlay')) {
    return false
  }
  if (!element.closest(`.library-layout, ${dialogSelector}`)) {
    return false
  }
  const sideways = key === 'ArrowLeft' || key === 'ArrowRight'
  return !(sideways && element.matches('[role="slider"], [data-sn-adjust]'))
}

/**
 * For a radio option's `onFocus`. Radix chooses a radio option when an arrow key moves the focus onto it, for stepping
 * through a group with the arrows. Here the arrows move around the page, so passing through a group of options, such as
 * the cover size, would change the setting: an option is chosen only with Enter, Space, the confirm button or a click
 */
export function chooseOnlyWhenPressed(event: { preventDefault: () => void }) {
  event.preventDefault()
}

type CancelHandler = () => void
let cancelHandler: CancelHandler | undefined
export function onCancel(handler: CancelHandler) {
  cancelHandler = handler
}
export function offCancel() {
  cancelHandler = undefined
}
export function cancel() {
  try {
    if (cancelHandler) {
      cancelHandler()
    } else {
      globalThis.history.back()
    }
  } catch {}
}

/** What a controller pressed, as something open over the page may take it: the confirm button, or a direction */
export type ControllerPress = 'confirm' | Direction
type PressHandler = (press: ControllerPress) => boolean
let pressHandler: PressHandler | undefined
/**
 * For something open with a use of its own for a controller's buttons, such as the media viewer, where left and right
 * turn the slides and confirm plays the video. A controller sends no keys, so what's open can't take its presses as it
 * takes the keyboard's. The handler says whether it took the press; one it didn't moves the focus, or presses what has it
 */
export function onControllerPress(handler: PressHandler) {
  pressHandler = handler
}
export function offControllerPress() {
  pressHandler = undefined
}
/** Whether what's open took the press itself */
export function takeControllerPress(press: ControllerPress) {
  try {
    return pressHandler?.(press) ?? false
  } catch {
    return false
  }
}

function inSidebar(element: unknown) {
  return element instanceof HTMLElement && Boolean(element.closest('aside'))
}

/** Where a left or right move starts from, while it's looking for where to go */
let sidewaysFrom: HTMLElement | undefined

/**
 * Left and right go only to something beside you, in the same row: at the end of a row the focus stays there, rather
 * than jumping to the row above or its "See all". Going between the page and the sidebar is the exception
 */
function isBeside(element: HTMLElement) {
  if (!sidewaysFrom || inSidebar(sidewaysFrom) !== inSidebar(element)) {
    return true
  }
  const from = sidewaysFrom.getBoundingClientRect()
  const to = element.getBoundingClientRect()
  return to.bottom > from.top + 1 && to.top < from.bottom - 1
}

/** How much of a picture its row shows, across */
function shownFraction(rect: DOMRect, shown: DOMRect) {
  return (Math.min(rect.right, shown.right) - Math.max(rect.left, shown.left)) / Math.max(rect.width, 1)
}

/**
 * Up and down go to the nearest row, then land on something mostly in view in it: a picture cut off at a sideways row's
 * edge gives way to the nearest one beside it that's shown. Leaving cut-off pictures out of the search instead could pass
 * over the whole row for one further down. Left and right still reach a cut-off picture, scrolling it into view
 */
function shownInRow(element: unknown) {
  if (!(element instanceof HTMLElement)) {
    return element
  }
  const row = element.parentElement?.closest<HTMLElement>('.overflow-x-auto, .overflow-x-scroll')
  if (!row) {
    return element
  }
  const shown = row.getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  if (shownFraction(rect, shown) >= 0.5) {
    return element
  }
  const center = rect.left + rect.width / 2
  let best: HTMLElement | undefined
  let bestDistance = Infinity
  for (const candidate of row.querySelectorAll<HTMLElement>(navigableSelector)) {
    const candidateRect = candidate.getBoundingClientRect()
    const level = candidateRect.bottom > rect.top && candidateRect.top < rect.bottom
    const distance = Math.abs(candidateRect.left + candidateRect.width / 2 - center)
    if (isNavigable(candidate) && level && shownFraction(candidateRect, shown) >= 0.5 && distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best ?? element
}

function headingOf(section: HTMLElement | null | undefined) {
  return section?.querySelector<HTMLElement>('[data-sn-heading]') ?? undefined
}

/**
 * A part's heading, such as a row of games on Home with Shuffle and See all at its far end, is gone through on the way
 * up and passed over on the way down. Up from the games stops on the heading's controls before the part above; down
 * goes from the heading, or from above the part, to its games. By the screen alone, up went over the heading, since
 * its controls aren't above the games, and down from a game near the right went to the next heading's See all
 */
function aroundHeading(from: Element, chosen: unknown, direction: Direction) {
  if (!(from instanceof HTMLElement) || (direction !== 'up' && direction !== 'down')) {
    return
  }
  const here = from.getBoundingClientRect()
  const centre = here.left + here.width / 2
  // The first row of a part's own controls, under its heading, and in it the one nearest across
  function firstRow(section: HTMLElement, heading: HTMLElement) {
    const body = controlsIn(section).filter(
      (control) => !heading.contains(control) && control.getBoundingClientRect().top >= here.bottom - 1,
    )
    if (body.length === 0) {
      return
    }
    const top = Math.min(...body.map((control) => control.getBoundingClientRect().top))
    const row = body.filter((control) => control.getBoundingClientRect().top < top + 8)
    return shownInRow(nearestAcross(row, centre))
  }
  const section = from.closest<HTMLElement>(sectionSelector)
  const heading = headingOf(section)
  if (direction === 'up') {
    if (!section || !heading || heading.contains(from) || (chosen instanceof Node && section.contains(chosen))) {
      return
    }
    const controls = controlsIn(heading).filter((control) => control.getBoundingClientRect().bottom <= here.top + 1)
    return controls.length > 0 ? nearestAcross(controls, centre) : undefined
  }
  if (section && heading?.contains(from)) {
    return chosen instanceof Node && section.contains(chosen) && !heading.contains(chosen)
      ? undefined
      : firstRow(section, heading)
  }
  const into = chosen instanceof HTMLElement ? chosen.closest<HTMLElement>('[data-sn-heading]') : null
  const below = into?.closest<HTMLElement>(sectionSelector)
  return into && below && !below.contains(from) ? firstRow(below, into) : undefined
}

/**
 * Up and down go to the nearest row that way, and in it the control nearest across. The library ranks controls by how
 * far across they are first, so from a button on the left, a wide control on the right several rows down beat the
 * narrower ones in the rows between, such as the switches and menus in Settings; and anything as wide as the page, such
 * as a console's Emulator options, counted as straight below and beat the rows between it and the top
 */
function nearestRow(from: Element, chosen: EventTarget | null, direction: Direction) {
  if (!(from instanceof HTMLElement) || !(chosen instanceof HTMLElement)) {
    return chosen
  }
  const here = from.getBoundingClientRect()
  const there = chosen.getBoundingClientRect()
  const area = areaOf(chosen)
  if (!area) {
    return chosen
  }
  const down = direction === 'down'
  // How far that way a control's middle is from here, and whether it's past here. By the middle rather than the near
  // edge: a tall control, such as a game's box art, reaches close by its edge, and then the controls beside it, the
  // game's Start and About, all counted as one row with it, and the nearest across of those was chosen
  function gap(rect: DOMRect) {
    const middle = rect.top + rect.height / 2
    return down ? middle - here.bottom : here.top - middle
  }
  function beyond(rect: DOMRect) {
    return down ? rect.top + rect.height / 2 > here.bottom : rect.top + rect.height / 2 < here.top
  }
  // How far across a control is from here, nothing where they overlap
  function aside(rect: DOMRect) {
    return Math.max(0, rect.left - here.right, here.left - rect.right)
  }
  // With something straight that way, a nearer row only counts where it's nearer across than that is away: so from a
  // field on the right of a dialog, down is the field below it, not the box art's buttons on the left. Something much
  // wider than here, such as a console's Emulator options as wide as the page, overlaps everything and isn't straight
  // that way for it: the settings on the right between still come first
  const straight = there.right > here.left && there.left < here.right && there.width <= here.width * 3
  const candidates = controlsIn(area).filter((candidate) => {
    const rect = candidate.getBoundingClientRect()
    return (
      candidate !== from &&
      beyond(rect) &&
      gap(rect) < gap(there) &&
      (!straight || aside(rect) < gap(there)) &&
      inSidebar(candidate) === inSidebar(chosen) &&
      inTopLayer(candidate) &&
      !candidate.closest('[inert]')
    )
  })
  if (candidates.length === 0) {
    return chosen
  }
  let [nearest] = candidates
  for (const candidate of candidates) {
    if (gap(candidate.getBoundingClientRect()) < gap(nearest.getBoundingClientRect())) {
      nearest = candidate
    }
  }
  const row = nearest.getBoundingClientRect()
  const inRow = candidates.filter((candidate) => {
    const rect = candidate.getBoundingClientRect()
    return rect.bottom > row.top + 1 && rect.top < row.bottom - 1
  })
  return nearestAcross(inRow, here.left + here.width / 2)
}

/**
 * Brings what has the focus into view: a game's whole entry, with its console line, not only its link. The browser
 * scrolls smoothly by itself, so another press can head somewhere else straight away and the scrolling changes course,
 * rather than each press waiting for the last to finish
 */
function bringIntoView(element: unknown) {
  if (!(element instanceof HTMLElement)) {
    return
  }
  const box = (element.dataset.snFocusParent !== undefined && element.parentElement) || element
  const behavior: ScrollBehavior = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ? 'auto'
    : 'smooth'
  scrollIntoView(box, {
    behavior(actions) {
      let pageTop: number | undefined
      for (const { el, left, top } of actions) {
        if (el === document.scrollingElement || el === document.documentElement) {
          pageTop = top
        } else {
          el.scroll({ behavior, left, top })
        }
      }
      // Where the page is heading, moved on so what has the focus is clear of a bar pinned to the bottom of the screen
      const target = pageTop ?? globalThis.scrollY
      const top = target + Math.max(0, coveredByBottomBar(box, target - globalThis.scrollY))
      if (Math.round(top) !== Math.round(globalThis.scrollY)) {
        globalThis.scrollTo({ behavior, top })
      }
    },
    block: 'center',
    scrollMode: 'if-needed',
    // Only what really scrolls: a clipped box, like Home's banner behind its art, would otherwise be nudged
    skipOverflowHiddenElements: true,
  })
}

/**
 * How much of a box a bar pinned to the bottom of the screen (the controller hints on a computer, the tabs on a phone)
 * would cover once the page has scrolled by `pageShift`; that still counts as on screen otherwise
 */
function coveredByBottomBar(box: HTMLElement, pageShift: number) {
  const bar = [...document.querySelectorAll<HTMLElement>('[data-sn-bottom-bar]')].find(
    (element) => element.getBoundingClientRect().height > 0,
  )
  if (!bar || box.closest('[data-sn-bottom-bar], [role="dialog"], [role="alertdialog"]')) {
    return 0
  }
  const rect = box.getBoundingClientRect()
  const barRect = bar.getBoundingClientRect()
  // Only what's beside the bar, not the sidebar to its left
  if (rect.right <= barRect.left || rect.left >= barRect.right) {
    return 0
  }
  return rect.bottom - pageShift + 8 - barRect.top
}

let moving = false
export function move(direction?: Direction) {
  if (moving || !direction) {
    return
  }
  // With nothing chosen yet, the first press only shows where you are, on the first thing on the page
  const before = document.activeElement
  resetFocus()
  if (!document.activeElement || document.activeElement !== before) {
    return
  }
  const currentActiveElement = document.activeElement
  // A control that left and right change, such as the volume, is told which way instead of losing the focus
  if (
    (direction === 'left' || direction === 'right') &&
    currentActiveElement instanceof HTMLElement &&
    currentActiveElement.dataset.snAdjust !== undefined
  ) {
    currentActiveElement.dispatchEvent(new CustomEvent('sn:adjust', { detail: direction }))
    return
  }
  // Along a row that scrolls sideways, the next game in it, even while it's still hidden past the row's edge because the
  // row is catching up with quick presses; the sidebar or the edge only once the row has no more that way
  const inRow = nextInRow(currentActiveElement, direction)
  if (inRow) {
    focus(inRow)
    bringIntoView(inRow)
    return
  }
  // Right past a row's last game stays on it, with the row at its end, rather than looking around the page for
  // something further right, which can land below the row. Left past the first still goes to the sidebar
  if (inRow === null && direction === 'right') {
    scrollToEdge(currentActiveElement, direction)
    return
  }
  const vertical = direction === 'up' || direction === 'down'
  const inColumns = moveInColumns(currentActiveElement, direction)
  if (inColumns !== undefined) {
    if (inColumns) {
      focus(inColumns)
      bringIntoView(inColumns)
    }
    return
  }
  return new Promise<void>((resolve) => {
    const abortController = new AbortController()
    let found = false
    function handleWillFocus(event: Event) {
      found = true
      moving = true
      focus(currentActiveElement)
      const inNearestRow = vertical
        ? shownInRow(nearestRow(currentActiveElement, event.target, direction))
        : event.target
      const nextActiveElement =
        (vertical && aroundHeading(currentActiveElement, inNearestRow, direction)) || inNearestRow
      event.preventDefault()
      // Up and down from the sidebar stay in it; left and right go to the page
      if (vertical && inSidebar(currentActiveElement) && !inSidebar(nextActiveElement)) {
        moving = false
        abortController.abort()
        resolve()
        return
      }
      // The focus moves first, so the highlight heads straight for what's next while a row or the page scrolls it into
      // view, rather than riding along with what was focused and jumping once the scrolling stops
      focus(nextActiveElement)
      bringIntoView(nextActiveElement)
      moving = false
      abortController.abort()
      resolve()
    }
    document.body.addEventListener('sn:willfocus', handleWillFocus, { capture: true, signal: abortController.signal })
    // Up and down from the page look only in the page: past its end isn't the sidebar's Settings
    document.documentElement.classList.toggle('sn-in-page', vertical && !inSidebar(currentActiveElement))
    sidewaysFrom = vertical || !(currentActiveElement instanceof HTMLElement) ? undefined : currentActiveElement
    SpatialNavigation.move(direction)
    sidewaysFrom = undefined
    document.documentElement.classList.remove('sn-in-page')
    // Nothing more that way: what's there is scrolled to its edge, so a heading or the end of a row can be seen
    if (!found) {
      abortController.abort()
      scrollToEdge(currentActiveElement, direction)
      resolve()
    }
  })
}

/**
 * For left and right in a row that scrolls sideways: its nearest game (or picture) that way, level with this one; `null`
 * at the row's end
 */
function nextInRow(from: Element, direction: Direction) {
  if ((direction !== 'left' && direction !== 'right') || !(from instanceof HTMLElement)) {
    return
  }
  const row = from.parentElement?.closest<HTMLElement>('.overflow-x-auto, .overflow-x-scroll, .rt-ScrollAreaViewport')
  // Home's rows count even when they fit without scrolling. A Radix scrolling box only when it scrolls sideways, like a
  // game's screenshots: one that scrolls up and down, like the sidebar's consoles or a dialog, isn't a row
  if (!row || inSidebar(from) || (row.matches('.rt-ScrollAreaViewport') && !scrollsAlong(row, false))) {
    return
  }
  const here = from.getBoundingClientRect()
  const center = here.left + here.width / 2
  let best: HTMLElement | undefined
  let bestDistance = Infinity
  for (const candidate of row.querySelectorAll<HTMLElement>(navigableSelector)) {
    if (candidate === from || !isNavigable(candidate) || candidate.dataset.snSkip !== undefined) {
      continue
    }
    const rect = candidate.getBoundingClientRect()
    const level = rect.bottom > here.top && rect.top < here.bottom
    const distance = (rect.left + rect.width / 2 - center) * (direction === 'right' ? 1 : -1)
    if (level && distance > 1 && distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  // None that way in the row: `null`, as against `undefined` for not being in a row at all
  return best ?? null
}

function scrollsAlong(element: HTMLElement, vertical: boolean) {
  const overflow = getComputedStyle(element)[vertical ? 'overflowY' : 'overflowX']
  const room = vertical ? element.scrollHeight - element.clientHeight : element.scrollWidth - element.clientWidth
  return room > 1 && (overflow === 'auto' || overflow === 'scroll')
}

/**
 * Scrolls what holds the focus as far as it goes in a direction: a row that scrolls sideways for left and right, a
 * scrolling box (a dialog, the sidebar) or else the page for up and down. Nothing scrolls where nothing can
 */
function scrollToEdge(from: Element, direction: Direction) {
  const vertical = direction === 'up' || direction === 'down'
  const toStart = direction === 'up' || direction === 'left'
  let box: HTMLElement | undefined
  for (let node = from.parentElement; node && node !== document.body; node = node.parentElement) {
    if (scrollsAlong(node, vertical)) {
      box = node
      break
    }
    // Something fixed, like the sidebar or a game's menu, doesn't move with the page
    if (getComputedStyle(node).position === 'fixed') {
      return
    }
  }
  if (box) {
    const end = vertical ? box.scrollHeight : box.scrollWidth
    box.scrollTo({ behavior: 'smooth', [vertical ? 'top' : 'left']: toStart ? 0 : end })
  } else if (vertical) {
    globalThis.scrollTo({ behavior: 'smooth', top: toStart ? 0 : document.documentElement.scrollHeight })
  }
}

/** Whether an element is drawn at all: one hidden, such as a link shown only on a phone, can't take the focus */
function isShown(element: Element) {
  return element.getClientRects().length > 0
}

export function resetFocus({ force }: { force?: boolean } = {}) {
  // In a dialog, its first control
  const dialog = openDialog()
  if (dialog) {
    if (!isNavigable(document.activeElement) || !dialog.contains(document.activeElement)) {
      focus([...dialog.querySelectorAll(navigableSelector)].find((element) => isNavigable(element) && isShown(element)))
    }
    return
  }
  if (!isNavigable(document.activeElement) || force) {
    // The first thing on the page to go to: Continue or Start where there's a game to play, then the first game in a
    // list, then anything in the page, such as the first console on the Consoles page, then where you are in the sidebar
    const selectors = ['.launch-button', '.game-entry', `main ${navigableSelector}`, '.sidebar-link.active']
    for (const selector of selectors) {
      // The first that's drawn: one that isn't would take the place of the rest and leave the focus where it was
      const element = [...document.querySelectorAll(selector)].find(
        (candidate) => isNavigable(candidate) && isShown(candidate),
      )
      if (element) {
        focus(element)
        return
      }
    }
  }
}

// A page drawn over the whole library, such as the join page, marked `data-sn-layer`: while it's there, only its own
// controls (and a dialog's) can be moved to
const layerSelector = '[data-sn-layer]'

function inTopLayer(element: HTMLElement) {
  const layer = [...document.querySelectorAll<HTMLElement>(layerSelector)].at(-1)
  return !layer || layer.contains(element) || Boolean(element.closest(dialogSelector))
}

/**
 * Makes everything in the library's layout around `layer` unreachable while it's over it: by the arrows, Tab and a
 * screen reader alike, as if it weren't there. Returns how to give it back
 */
export function holdLayer(layer: HTMLElement) {
  const held: HTMLElement[] = []
  for (let node = layer; node.parentElement && node !== document.body; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert) {
        sibling.inert = true
        held.push(sibling)
      }
    }
    if (node.parentElement.matches('.library-layout')) {
      break
    }
  }
  return () => {
    for (const element of held) {
      element.inert = false
    }
  }
}

export function init() {
  SpatialNavigation.set({
    navigableFilter: (element: HTMLElement) =>
      !holdsControls(element) && isBeside(element) && inTopLayer(element) && !element.closest('[inert]'),
  })

  SpatialNavigation.add({
    restrict: 'self-only',
    // the sidebar is left out while moving up or down in the page (see move)
    selector: `.library-layout ${navigableSelector}:not(html.sn-in-page aside *)`,
  })

  SpatialNavigation.add({
    restrict: 'self-only',
    selector: '.game-overlay [data-sn-enabled]',
  })

  // a dialog, such as Settings: the keys move only in it
  SpatialNavigation.add({
    restrict: 'self-only',
    selector: `:is(${dialogSelector}) ${navigableSelector}`,
  })

  // game-overlay
  resetFocus()
}

// Shift and an arrow (or a gamepad's shoulder buttons) jump instead of stepping: up and down to the previous or next part
// of the page, such as Home's rows or a list's games, and left and right to the ends of the row. A part taller than the
// screen is jumped through a screen at a time

const sectionSelector = '[data-sn-section]'

/** The dialog, sidebar or page the element is in: jumps stay in it */
function areaOf(element: HTMLElement) {
  return element.closest<HTMLElement>(`${dialogSelector}, aside, main`)
}

function shown(element: HTMLElement) {
  return element.offsetWidth > 0 && element.offsetHeight > 0
}

function controlsIn(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(navigableSelector)].filter(
    (element) => isNavigable(element) && shown(element),
  )
}

function middle(rect: DOMRect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/**
 * Where the arrows go in parts laid out in columns, such as Settings on a wide screen, or undefined where the usual way
 * holds; null stays put. Up and down keep to a column, going on to the top of the next one past its last control and to
 * the bottom of the one before past its first, in the order they're read. Left and right cross to the column beside where
 * nothing is beside you in the same row. Otherwise the nearest control by the screen can be in the other column, halfway
 * down it or back up, and the walk skips some settings and goes round others
 *
 * Panes (`data-sn-panes`), such as the accounts and the chosen one's details beside them, are columns that aren't read
 * one after another: up and down stay in a pane and stop at its ends (or go on to what's above them all), and left and
 * right cross to what's chosen in the pane beside, or its first control
 */
function moveInColumns(from: Element, direction: Direction) {
  const columns = from instanceof HTMLElement ? from.closest<HTMLElement>('[data-sn-columns], [data-sn-panes]') : null
  // Panes are side by side by their own layout, whatever it is; columns only while the page is wide enough for them
  const panes = columns?.dataset.snPanes !== undefined
  if (!columns || (!panes && getComputedStyle(columns).columnCount === 'auto')) {
    return
  }
  const parts = [...columns.children]
  // A column is the parts that start at the same left edge
  function leftOf(element: HTMLElement) {
    const part = parts.find((child) => child.contains(element))
    return Math.round(part?.getBoundingClientRect().left ?? 0)
  }
  // How far up or down from here, and how far across
  function away(rect: DOMRect) {
    return Math.abs(middle(rect).y - centre.y)
  }
  function across(rect: DOMRect) {
    return Math.abs(middle(rect).x - centre.x)
  }
  // The control in the row nearest up or down, and in it the one nearest across
  function nearest(candidates: HTMLElement[]) {
    const placed = candidates.map((control) => ({ control, rect: control.getBoundingClientRect() }))
    placed.sort((a, b) => away(a.rect) - away(b.rect) || across(a.rect) - across(b.rect))
    const [first] = placed
    if (!first) {
      return null
    }
    const row = placed.filter(({ rect }) => rect.bottom > first.rect.top + 1 && rect.top < first.rect.bottom - 1)
    row.sort((a, b) => across(a.rect) - across(b.rect))
    return row[0]?.control ?? first.control
  }
  const here = from.getBoundingClientRect()
  const centre = middle(here)
  const controls = controlsIn(columns).filter(
    (control) => control !== from && inTopLayer(control) && !control.closest('[inert]'),
  )
  const column = leftOf(from as HTMLElement)
  const lefts = [...new Set([column, ...controls.map((control) => leftOf(control))])].toSorted((a, b) => a - b)
  const ahead = direction === 'down' || direction === 'right'
  // Panes one under another, as on a phone, or with only one showing, move the usual way
  if (panes && lefts.length < 2) {
    return
  }
  const beside = lefts[lefts.indexOf(column) + (ahead ? 1 : -1)]
  function inColumn(left: number) {
    return controls.filter((control) => leftOf(control) === left)
  }
  // Where a pane is come into: what's chosen in it, such as the account whose details are beside the list, or else its
  // first control, at its top and on the left
  function intoPane(left: number) {
    const inPane = inColumn(left)
    const chosen = inPane.find((control) => control.matches('[aria-current="true"]'))
    if (chosen || inPane.length === 0) {
      return chosen ?? null
    }
    // Its top row is what starts within a few pixels of its highest control: a button beside a box can sit a little higher
    const top = Math.min(...inPane.map((control) => control.getBoundingClientRect().top))
    const row = inPane.filter((control) => control.getBoundingClientRect().top < top + 8)
    return row.toSorted((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]
  }

  if (direction === 'left' || direction === 'right') {
    const sameRow = inColumn(column).some((control) => {
      const rect = control.getBoundingClientRect()
      const past = ahead ? middle(rect).x > here.right : middle(rect).x < here.left
      return past && rect.bottom > here.top + 1 && rect.top < here.bottom - 1
    })
    if (sameRow || beside === undefined) {
      return
    }
    if (panes) {
      return intoPane(beside)
    }
    // In the column beside, the control nearest in height, then nearest across
    const placed = inColumn(beside).map((control) => ({ control, rect: control.getBoundingClientRect() }))
    placed.sort((a, b) => away(a.rect) - away(b.rect) || across(a.rect) - across(b.rect))
    return placed[0]?.control ?? null
  }

  const further = inColumn(column).filter((control) => {
    const { y } = middle(control.getBoundingClientRect())
    return ahead ? y > here.bottom : y < here.top
  })
  if (further.length > 0) {
    return nearest(further)
  }
  // A pane is a part of its own, not the next stretch of the one beside it: up and down stop at its ends
  if (beside !== undefined && !panes) {
    // The next column's first control, at its top and on the left, or the one before's last
    const ends = inColumn(beside).map((control) => ({ control, rect: control.getBoundingClientRect() }))
    ends.sort((a, b) => (ahead ? a.rect.top - b.rect.top : b.rect.bottom - a.rect.bottom) || a.rect.left - b.rect.left)
    return ends[0]?.control ?? null
  }
  // Past the end of the columns, what's beyond them, such as the page's heading above, or nothing
  const area = areaOf(columns)
  const box = columns.getBoundingClientRect()
  const outside = area
    ? controlsIn(area).filter((control) => {
        const rect = control.getBoundingClientRect()
        return (
          !columns.contains(control) &&
          !inSidebar(control) &&
          inTopLayer(control) &&
          (ahead ? rect.top >= box.bottom : rect.bottom <= box.top)
        )
      })
    : []
  return nearest(outside)
}

/** The part of the page the element is in, or the whole area where it isn't in one */
function sectionOf(element: HTMLElement, area: HTMLElement) {
  const section = element.closest<HTMLElement>(sectionSelector)
  return section && area.contains(section) ? section : area
}

function centreAcross(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return rect.left + rect.width / 2
}

/** The nearest control in the row the element is in, by how far across it is from x */
function nearestAcross(candidates: HTMLElement[], x: number) {
  return candidates.toSorted((a, b) => Math.abs(centreAcross(a) - x) - Math.abs(centreAcross(b) - x))[0]
}

/** A screen further down (or up) in a part taller than the screen, as near across as can be */
function aScreenOn(current: HTMLElement, section: HTMLElement, step: 1 | -1) {
  const from = current.getBoundingClientRect()
  const distance = window.innerHeight * 0.8
  const candidates = controlsIn(section).filter((element) => {
    const rect = element.getBoundingClientRect()
    return step === 1 ? rect.top >= from.top + distance : rect.bottom <= from.bottom - distance
  })
  if (candidates.length === 0) {
    return
  }
  const tops = candidates.map((element) => element.getBoundingClientRect().top)
  const rowTop = step === 1 ? Math.min(...tops) : Math.max(...tops)
  const row = candidates.filter((element) => Math.abs(element.getBoundingClientRect().top - rowTop) < 4)
  return nearestAcross(row, from.left + from.width / 2)
}

/** The first control of the next (or previous) part of the page */
function nextSection(current: HTMLElement, area: HTMLElement, step: 1 | -1) {
  const section = sectionOf(current, area)
  const from = current.getBoundingClientRect()
  const bounds = section.getBoundingClientRect()
  const tall =
    step === 1
      ? bounds.bottom > from.bottom + window.innerHeight * 0.8
      : bounds.top < from.top - window.innerHeight * 0.8
  if (tall) {
    const target = aScreenOn(current, section, step)
    if (target) {
      return target
    }
  }
  // Parts side by side, like Favorites and Recently added, are one step: the next is the nearest wholly below (above)
  const sections = [...area.querySelectorAll<HTMLElement>(sectionSelector)].filter(
    (other) =>
      other !== section && !other.contains(section) && !section.contains(other) && controlsIn(other).length > 0,
  )
  const beyond = sections
    .filter((other) => {
      const rect = other.getBoundingClientRect()
      return step === 1 ? rect.top >= bounds.bottom - 4 : rect.bottom <= bounds.top + 4
    })
    .toSorted((a, b) => {
      const ra = a.getBoundingClientRect()
      const rb = b.getBoundingClientRect()
      const gap = step === 1 ? ra.top - rb.top : rb.bottom - ra.bottom
      // the same distance: the one under (over) where you are
      return Math.abs(gap) > 4 ? gap : Math.abs(ra.left - from.left) - Math.abs(rb.left - from.left)
    })
  const next = beyond[0]
  return next ? landingIn(next) : undefined
}

/** Where a jump into a part lands: Continue or Start in the banner, else its first game rather than its heading's "See all" */
function landingIn(section: HTMLElement) {
  const controls = controlsIn(section)
  return (
    controls.find((element) => element.matches('.launch-button')) ??
    controls.find((element) => !element.closest('[data-sn-heading]')) ??
    controls[0]
  )
}

/** The control at the far end of the row the element is in */
function rowEnd(current: HTMLElement, area: HTMLElement, step: 1 | -1) {
  const from = current.getBoundingClientRect()
  const row = controlsIn(area).filter((element) => {
    const rect = element.getBoundingClientRect()
    return rect.bottom > from.top + 1 && rect.top < from.bottom - 1
  })
  const lefts = row.map((element) => element.getBoundingClientRect().left)
  const edge = step === 1 ? Math.max(...lefts) : Math.min(...lefts)
  return row.find((element) => element.getBoundingClientRect().left === edge)
}

export function jump(direction?: Direction) {
  if (moving || !direction) {
    return
  }
  const before = document.activeElement
  resetFocus()
  const current = document.activeElement
  if (!(current instanceof HTMLElement) || current !== before) {
    return
  }
  const area = areaOf(current)
  if (!area) {
    return move(direction)
  }
  const step = direction === 'down' || direction === 'right' ? 1 : -1
  const target =
    direction === 'up' || direction === 'down' ? nextSection(current, area, step) : rowEnd(current, area, step)
  if (!target || target === current) {
    // Already at the start of the row: on to the sidebar, as left does
    if (direction === 'left') {
      return move(direction)
    }
    return
  }
  focus(target)
  bringIntoView(target)
}
