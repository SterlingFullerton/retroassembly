import type { CoreOption, OptionDiagram } from './types.d.ts'

// A drawing of each layout, in a box 28 wide and 20 tall: the top screen and the bottom (touch) screen, 4 to 3 as the
// DS's are. A large-screen layout has the other screen small beside it; a hybrid one both screens small beside it
const large = { h: 13.5, w: 18, x: 1, y: 3.25 }
const small = { h: 4.5, w: 6, x: 21 }
const layoutDiagrams: Record<string, OptionDiagram> = {
  bottom: [{ h: 13.5, screen: 'bottom', w: 18, x: 5, y: 3.25 }],
  'bottom-top': [
    { h: 8.25, screen: 'bottom', w: 11, x: 8.5, y: 1 },
    { h: 8.25, screen: 'top', w: 11, x: 8.5, y: 10.75 },
  ],
  'hybrid-bottom': [
    { ...large, screen: 'bottom' },
    { ...small, screen: 'top', y: 4.5 },
    { ...small, screen: 'bottom', y: 11 },
  ],
  'hybrid-top': [
    { ...large, screen: 'top' },
    { ...small, screen: 'top', y: 4.5 },
    { ...small, screen: 'bottom', y: 11 },
  ],
  'largescreen-bottom': [
    { ...large, screen: 'bottom' },
    { ...small, screen: 'top', y: 7.75 },
  ],
  'largescreen-top': [
    { ...large, screen: 'top' },
    { ...small, screen: 'bottom', y: 7.75 },
  ],
  'left-right': [
    { h: 9, screen: 'top', w: 12, x: 1.5, y: 5.5 },
    { h: 9, screen: 'bottom', w: 12, x: 14.5, y: 5.5 },
  ],
  'right-left': [
    { h: 9, screen: 'bottom', w: 12, x: 1.5, y: 5.5 },
    { h: 9, screen: 'top', w: 12, x: 14.5, y: 5.5 },
  ],
  top: [{ h: 13.5, screen: 'top', w: 18, x: 5, y: 3.25 }],
  'top-bottom': [
    { h: 8.25, screen: 'top', w: 11, x: 8.5, y: 1 },
    { h: 8.25, screen: 'bottom', w: 11, x: 8.5, y: 10.75 },
  ],
}

// melonDS DS keeps up to eight screen layouts and steps through them with a button (the RetroPad's R3). The app has it
// keep one (melonds_number_of_screen_layouts, see defaultPreference), so the first is the game's layout.
// The core's turned layouts (rotate-left, rotate-right, rotate-180) are left out on purpose: the pause menu's Rotate
// turns the picture, whatever the emulator, and the two together would turn it twice. Its flipped large-screen and
// hybrid layouts are left out too, to keep the list short enough to step through
export const melondsdsOptions: CoreOption[] = [
  {
    diagrams: layoutDiagrams,
    labels: {
      bottom: 'Bottom Only',
      'bottom-top': 'Bottom/Top',
      'hybrid-bottom': 'Hybrid Bottom',
      'hybrid-top': 'Hybrid Top',
      'largescreen-bottom': 'Large Bottom',
      'largescreen-top': 'Large Top',
      'left-right': 'Left/Right',
      'right-left': 'Right/Left',
      top: 'Top Only',
      'top-bottom': 'Top/Bottom',
    },
    name: 'melonds_screen_layout1',
    options: [
      'top-bottom',
      'bottom-top',
      'left-right',
      'right-left',
      'top',
      'bottom',
      'largescreen-top',
      'largescreen-bottom',
      'hybrid-top',
      'hybrid-bottom',
    ],
    title: 'Screen layout',
  },
  // In the DS's own pixels, between the screens of a layout with one over the other. The core takes every whole number
  // up to 126; these are the ones worth picking between
  {
    name: 'melonds_screen_gap',
    options: ['0', '8', '16', '32', '64', '90', '126'],
    title: 'Screen gap',
  },
  // How many times larger the large screen is than the small ones, in a large-screen or hybrid layout
  {
    name: 'melonds_hybrid_ratio',
    options: ['2', '3'],
    title: 'Large screen ratio',
  },
  // Which screens a hybrid layout shows small beside the large one: both, or only the one that isn't large
  {
    labels: { both: 'Both', one: 'One' },
    name: 'melonds_hybrid_small_screen',
    options: ['both', 'one'],
    title: 'Hybrid small screens',
  },
]
