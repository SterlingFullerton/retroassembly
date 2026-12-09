import type { CoreOption } from './types.d.ts'

export const desmumeOptions: CoreOption[] = [
  {
    name: 'desmume_frameskip',
    options: ['0', '1', '2', '3', '4', '5'],
    title: 'Frameskip',
  },
  {
    name: 'desmume_screens_layout',
    options: ['top/bottom', 'bottom/top', 'left/right', 'right/left', 'top only', 'bottom only'],
    title: 'Screen layout',
  },
  {
    name: 'desmume_screens_gap',
    options: ['0', '5', '64', '90'],
    title: 'Screen Gap',
  },
  // The core offers up to 10x (2560x1920). Only up to 4x is listed on purpose: in the browser DeSmuME draws on the
  // processor, and 4x is already more than most devices keep up with
  {
    name: 'desmume_internal_resolution',
    options: ['256x192', '512x384', '768x576', '1024x768'],
    title: 'Internal resolution (restart)',
  },
  {
    defaultOption: 'enabled',
    name: 'desmume_advanced_timing',
    options: ['enabled', 'disabled'],
    title: 'Accurate timing (slower)',
  },
  {
    name: 'desmume_firmware_language',
    options: ['Auto', 'English', 'Japanese', 'French', 'German', 'Italian', 'Spanish'],
    title: 'Firmware language',
  },
]
