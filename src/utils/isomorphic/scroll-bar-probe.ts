/**
 * The class on <html> when the browser draws its own scroll bars, as it doesn't style ::-webkit-scrollbar: Firefox and
 * the browsers built on it. styles/globals.css hides them there, and utils/client/scroll-bars.ts draws its own
 */
export const nativeScrollBarsClass = 'native-scrollbars'

/** The width the probe asks its scroll bar for, which no browser's own bar is */
const probeWidth = 23

/**
 * A script for the page's head, run before it's first drawn: it gives a box a scroll bar styled to an odd width, and
 * marks <html> when the bar isn't that wide. Asking the browser, with CSS.supports('selector(::-webkit-scrollbar)'),
 * isn't enough: that says whether it can read the selector, and Waterfox says it can, though it doesn't style the bar.
 * The box's own scrollbar-width and scrollbar-color are put back to auto, as Chromium leaves ::-webkit-scrollbar be
 * once either is set.
 *
 * Where a plain box's bar takes no room either, as the browser lays its bars over the page or draws none, the two can't
 * be told apart: Firefox on a Mac does so, and so does Chromium run unseen. Only Firefox's engine, which still knows
 * its own -moz- properties, is marked then
 */
export const scrollBarProbe = `(() => {
  try {
    const root = document.documentElement
    const style = document.createElement('style')
    style.textContent = '.scroll-bar-probe::-webkit-scrollbar{width:${probeWidth}px}'
    const box = document.createElement('div')
    box.style.cssText = 'position:absolute;top:-9999px;width:100px;height:50px;overflow:scroll;scrollbar-width:auto;scrollbar-color:auto'
    const plain = box.cloneNode()
    box.className = 'scroll-bar-probe'
    root.append(style, box, plain)
    const styled = box.offsetWidth - box.clientWidth
    const own = plain.offsetWidth - plain.clientWidth
    const gecko = CSS.supports('-moz-appearance', 'none') || CSS.supports('-moz-orient', 'inline')
    if (styled !== ${probeWidth} && (styled !== 0 || own !== 0 || gecko)) {
      root.classList.add('${nativeScrollBarsClass}')
    }
    style.remove()
    box.remove()
    plain.remove()
  } catch {}
})()`
