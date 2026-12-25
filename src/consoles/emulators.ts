import type { EmulatorDefinition } from './types.ts'

export const emulators = {
  a5200: { displayName: 'a5200', launch: { attachVirtualGamepad: true, stickAxes: 'both' }, source: 'bundled' },
  // The current DeSmuME: more accurate than DeSmuME 2015, and slower
  desmume: {
    displayName: 'DeSmuME',
    launch: { audioLatency: 160, heavy: true },
    saveFileType: 'dsv',
    source: 'bundled',
  },
  desmume2015: {
    displayName: 'DeSmuME 2015',
    launch: { audioLatency: 160, heavy: true },
    saveFileType: 'dsv',
    source: 'bundled',
  },
  // The GameCube's and Wii's: the Dolphin web player, not a RetroArch core. It runs in a frame of its own, driven by
  // messages (see src/emulator/dolphin/), on threads, so its games' pages are cross-origin isolated. Its own saves are
  // a folder of files (memory card files, a Wii title's data), kept as one zip
  dolphin: {
    displayName: 'Dolphin',
    launch: { heavy: true, threads: true },
    saveFileType: 'zip',
    source: 'frame',
  },
  fbneo: { displayName: 'FinalBurn Neo', launch: { attachVirtualGamepad: true }, source: 'retroarch' },
  fceumm: { displayName: 'FCEUmm', source: 'retroarch' },
  freechaf: { displayName: 'FreeChaF', launch: { attachVirtualGamepad: true }, source: 'retroarch' },
  gambatte: { displayName: 'Gambatte', source: 'retroarch' },
  // Gambatte built for this fork, for Game Boy games linked as by a link cable: both players' Game Boys run on the
  // host's computer, their cable's bytes passed through the page (see src/assets/cores/readme.md). Not offered for
  // playing alone. Its build is slower per frame, but it isn't marked heavy: a linked game is never run ahead or rewound
  // anyway (see getLinkedRetroarchConfig), and heavy changes nothing else for it
  gambattelink: { displayName: 'Gambatte', source: 'bundled' },
  gearboy: { displayName: 'Gearboy', source: 'retroarch' },
  gearcoleco: {
    displayName: 'Gearcoleco',
    launch: { attachVirtualGamepad: true, stickAxes: 'left' },
    source: 'retroarch',
  },
  gearsystem: { displayName: 'Gearsystem', source: 'retroarch' },
  genesis_plus_gx: { displayName: 'Genesis Plus GX', source: 'retroarch' },
  gw: { displayName: 'GW', source: 'retroarch' },
  handy: { displayName: 'Handy', source: 'retroarch' },
  mame2003_plus: { displayName: 'MAME 2003-Plus', source: 'retroarch' },
  mednafen_lynx: { displayName: 'Beetle Lynx', source: 'retroarch' },
  mednafen_ngp: { displayName: 'Beetle NeoPop', source: 'retroarch' },
  mednafen_pce_fast: { displayName: 'Beetle PC Engine Fast', source: 'retroarch' },
  mednafen_vb: { displayName: 'Beetle VB', launch: { attachVirtualGamepad: true }, source: 'retroarch' },
  mednafen_wswan: { displayName: 'Beetle Wonderswan', source: 'retroarch' },
  // Built for this fork. It writes the game's save as a plain .sav, which the DeSmuMEs' .dsv is not
  melonds: {
    displayName: 'melonDS',
    launch: { audioLatency: 160, heavy: true },
    saveFileType: 'sav',
    source: 'bundled',
  },
  // Built for this fork, the DS's emulator by default. Its linked games, played as by local wireless, run a build of its
  // own: every player's DS on the host's computer, one linked to the next through the page (see
  // src/assets/cores/readme.md). Its save is melonDS's, alone as linked (see emulator/linked-ds/kinds.ts)
  melondsds: {
    displayName: 'melonDS DS',
    launch: { audioLatency: 160, heavy: true },
    source: 'bundled',
  },
  mgba: { displayName: 'mGBA', source: 'retroarch' },
  mupen64plus_next: {
    displayName: 'Mupen64Plus-Next',
    launch: {
      attachVirtualGamepad: true,
      canvasThumbnail: true,
      heavy: true,
      nudgeAfterStart: true,
      // GLideN64's list of shader keys, which a patch has it write as each new one is compiled
      shaderCache: { extension: '.keys', folder: 'system/Mupen64plus/shaders' },
      stickAxes: 'both',
    },
    source: 'bundled',
  },
  nestopia: { displayName: 'Nestopia', source: 'retroarch' },
  o2em: { displayName: 'O2EM', launch: { attachVirtualGamepad: true }, source: 'retroarch' },
  pcsx_rearmed: {
    displayName: 'PCSX ReARMed',
    launch: { attachVirtualGamepad: true, dualShockRemap: true, heavy: true, stickAxes: 'both' },
    source: 'retroarch',
  },
  picodrive: { displayName: 'PicoDrive', source: 'retroarch' },
  // PSP, built for this fork from EmulatorJS's copy of PPSSPP, which keeps it building for browsers. Its games save
  // into folders on the memory stick. Its sound keeps 80 ms queued as a reserve against short stalls (patched into its
  // build), which RetroArch keeps there by aiming for half of this latency
  ppsspp: {
    displayName: 'PPSSPP',
    launch: {
      attachVirtualGamepad: true,
      audioLatency: 160,
      canvasThumbnail: true,
      heavy: true,
      // PPSSPP's shader cache, on its memory stick beside the saves, written from time to time as the game runs
      shaderCache: { extension: '.glshadercache', folder: 'saves/PPSSPP/PSP/SYSTEM/CACHE' },
      stickAxes: 'left',
      threads: true,
    },
    saveFileType: 'zip',
    saveFolder: 'PPSSPP/PSP/SAVEDATA',
    source: 'bundled',
  },
  prosystem: { displayName: 'ProSystem', launch: { attachVirtualGamepad: true }, source: 'bundled' },
  quicknes: { displayName: 'QuickNES', source: 'retroarch' },
  snes9x: { displayName: 'Snes9x', source: 'retroarch' },
  snes9x2002: { displayName: 'Snes9x 2002', source: 'retroarch' },
  snes9x2005: { displayName: 'Snes9x 2005', source: 'retroarch' },
  snes9x2010: { displayName: 'Snes9x 2010', source: 'retroarch' },
  stella2014: { displayName: 'Stella 2014', launch: { attachVirtualGamepad: true }, source: 'bundled' },
  tgbdual: { displayName: 'TGB Dual', source: 'retroarch' },
  vba_next: { displayName: 'VBA Next', source: 'retroarch' },
} as const satisfies Record<string, EmulatorDefinition>

export type CoreName = keyof typeof emulators
