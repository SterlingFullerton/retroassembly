# Stress tests

A small program for each console that loads its emulator as heavily as a demanding game, steadily and forever, with
nothing to press. A console's settings run its test for a few seconds under Performance, and recommend settings from
what it finds (see `src/emulator/auto-tune.ts`). They're our own code, built with open-source homebrew toolchains: no
BIOS, no microcode, no art or sound from any game.

Each console's folder builds its test with `./build.sh`, in Docker where the toolchain needs it, into
`out/<console>.<extension>`. The app serves the built tests from `public/stress-tests/`, which `copy.sh` fills.

What a test does, as far as its console allows:

- Keeps the console's CPU busy every frame, never waiting idle for the next one, which emulators skip quickly.
- Works the video chip hard: as many sprites as it can show, scrolling layers, and settings changed mid-frame, line by
  line, which emulators find costly to follow.
- Plays sound on every channel.
- Draws the same every frame, so any ten seconds of it say the same as any other.
- Shows its console's name, where it has a way to write text.

## Nintendo 64

libdragon, with its MIPS toolchain, in the image `n64/Dockerfile` makes. Two differences from a usual libdragon
program, for the emulators the app uses (Mupen64Plus with GLideN64, set as for games):

- It boots with our own boot code (`n64/boot`), not libdragon's IPL3, whose memory setup Mupen64Plus never finishes.
- It draws on the RDP from the CPU (`n64/src/rdp.c`), not through libdragon's RSP microcode, which the emulator's
  stand-in for games' microcode (HLE) doesn't run. The CPU works out every triangle, as a game's would be worked out
  for it, so the N64's CPU is busy all the time; that is the most the emulator does.
- It draws as a demanding game does, which is what tells devices apart: a textured, shaded, depth-buffered landscape,
  each row in a texture of its own, one texture painted afresh every frame, and 264 textured rectangles over it, each
  with a change of texture and of smoothing. Every change is a separate piece of drawing for the emulator: about 150
  a frame on screen, as Super Mario 64's busiest scenes ask (its play asks 25 to 50), with the same processor time at
  its peaks. A plain shaded landscape, as it was at first, took 16, and a phone that struggled with games ran it
  easily. The rectangles are what keep the console itself at 30 frames a second: they cost it next to nothing to ask
  for, where every triangle is worked out on its processor.

## Every console

| Console | Built with | Notes |
| --- | --- | --- |
| Nintendo 64 | libdragon (see above) | Own boot code; drawn on the RDP from the CPU |
| PlayStation | PSn00bSDK 0.24, amd64 image | A CD image (.chd) the emulator's own HLE BIOS boots; the GTE's lighting is kept among ordinary loads and stores, as pcsx_rearmed stalls on a tight loop of it |
| PSP | pspdev | An ISO with an unencrypted PRX |
| DS, GBA | devkitARM 20240918, with libnds 1.8 | The older libnds, for the 2015 DeSmuME core |
| Genesis/Mega Drive, 32X | SGDK 2.09; GCC 14 for the 32X's SH-2s | The 32X boots through PicoDrive's own stand-in for Sega's BIOS |
| Master System, Game Gear, SG-1000 | WLA-DX 10.7 (`sega-z80-common`) | |
| NES/Famicom, Disk System, SNES/Super Famicom, PC Engine, Atari 2600/5200/7800, Lynx | cc65 2.19 (`6502-common`) | The Disk System and Lynx need their BIOS to run; the Lynx's boot block comes from cc65's lynx.lib (zlib licence) |
| Game Boy, Game Boy Color | RGBDS 1.0.4 (`asl-common`) | |
| Neo Geo Pocket (Color), WonderSwan (Color), ColecoVision, Odyssey²/Videopac, Channel F | The Macro Assembler AS 1.42 (`asl-common`) | ColecoVision, Odyssey² and Channel F need their BIOS to run |
| Virtual Boy | GCC for the V810 (jbrandwood/v810-gcc) | |

The arcade and Game & Watch have none: their games are each their own machine.
