import type { CoreOption } from './types.d.ts'

// melonDS DS keeps up to eight screen layouts and steps through them with a button (the RetroPad's R3). The app has it
// keep one (melonds_number_of_screen_layouts, see defaultPreference), so the first is the game's layout.
// The core's turned layouts (rotate-left, rotate-right, rotate-180) are left out on purpose: the pause menu's Rotate
// turns the picture, whatever the emulator, and the two together would turn it twice. Its flipped large-screen and
// hybrid layouts are left out too, to keep the list short enough to step through
export const melondsdsOptions: CoreOption[] = [
  {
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
