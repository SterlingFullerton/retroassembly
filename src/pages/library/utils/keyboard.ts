/*
left, right, up, down, enter, kp_enter, tab, insert, del, end, home,
rshift, shift, ctrl, alt, space, escape, add, subtract, kp_plus, kp_minus,
f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, f12,
num0, num1, num2, num3, num4, num5, num6, num7, num8, num9, pageup, pagedown,
keypad0, keypad1, keypad2, keypad3, keypad4, keypad5, keypad6, keypad7, keypad8, keypad9,
period, capslock, numlock, backspace, multiply, divide, print_screen, scroll_lock,
tilde, backquote, pause, quote, comma, minus, slash, semicolon, equals, leftbracket,
backslash, rightbracket, kp_period, kp_equals, rctrl, ralt
*/
const knownKeyMap = {
  AltLeft: 'alt',
  AltRight: 'ralt',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  Backslash: 'backslash',
  Backspace: 'backspace',
  BracketLeft: 'leftbracket',
  BracketRight: 'rightbracket',
  CapsLock: 'capslock',
  Comma: 'comma',
  ControlLeft: 'ctrl',
  ControlRight: 'rctrl',
  Delete: 'del',
  End: 'end',
  Enter: 'enter',
  Equal: 'equals',
  Escape: 'escape',
  Home: 'home',
  Insert: 'insert',
  Minus: 'minus',
  NumpadAdd: 'add',
  NumpadDivide: 'divide',
  NumpadEnter: 'kp_enter',
  NumpadMultiply: 'multiply',
  NumpadSubtract: 'subtract',
  PageDown: 'pagedown',
  PageUp: 'pageup',
  Period: 'period',
  Quote: 'quote',
  Semicolon: 'semicolon',
  ShiftLeft: 'shift',
  ShiftRight: 'rshift',
  Slash: 'slash',
  Space: 'space',
  Tab: 'tab',
}

/**
 * The key a name of getKeyNameFromCode's is, as KeyboardEvent.code says it (`escape` is `Escape`, `a` is `KeyA`), for
 * what's told the keys by their codes: the Dolphin player's frame. Nothing for a name no key has
 */
export function getKeyCodeFromName(name: string) {
  const known = Object.entries(knownKeyMap).find(([, keyName]) => keyName === name)
  if (known) {
    return known[0]
  }
  if (/^[a-z]$/u.test(name)) {
    return `Key${name.toUpperCase()}`
  }
  if (/^num\d$/u.test(name)) {
    return `Digit${name.slice(3)}`
  }
  if (/^f\d{1,2}$/u.test(name)) {
    return name.toUpperCase()
  }
  if (/^keypad\d$/u.test(name)) {
    return `Numpad${name.slice(6)}`
  }
}

export function getKeyNameFromCode(code: string) {
  if (code in knownKeyMap) {
    return knownKeyMap[code]
  }
  if (code.startsWith('Key')) {
    return code.slice(3).toLowerCase()
  }
  if (code.startsWith('Digit')) {
    return `num${code.slice(5)}`
  }
  if (code.startsWith('F')) {
    return code.toLowerCase()
  }
  if (code.startsWith('Numpad')) {
    const keyName = code.slice(6).toLowerCase()
    if (/\d/u.test(keyName)) {
      return `keypad${keyName}`
    }
  }
}
