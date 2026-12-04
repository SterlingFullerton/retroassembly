; RetroAssembly's Game Gear stress test: a steady, heavy load for measuring how well a device runs Game Gear games.
; What it does is in ../sega-z80-common/mode4.asm; this file sets the console and the screen's layout, which is the
; Game Gear's 160 x 144 window (columns 6-25, rows 3-20) of the Master System's screen
.MEMORYMAP
  DEFAULTSLOT 0
  SLOT 0 START $0000 SIZE $8000
  SLOT 1 START $C000 SIZE $2000
.ENDME

.ROMBANKMAP
  BANKSTOTAL 1
  BANKSIZE $8000
  BANKS 1
.ENDRO

.SMSHEADER
  PRODUCTCODE 0, 0, 0
  VERSION 0
  REGIONCODE 7            ; Game Gear, international
  RESERVEDSPACE $FF, $FF
.ENDSMS

.DEFINE GAMEGEAR
.DEFINE VDP_REGISTER_0 $36
; Text in rows 3-4 (lines 24-39): the lines around them get no scroll (each line interrupt sets the next line's).
; Eight bands of lanterns fill lines 40-167 exactly, so they only bob sideways
.DEFINE TEXT_LINE_FIRST 16
.DEFINE TEXT_LINE_COUNT 30
.DEFINE SAT_BAND_TOP 39            ; a sprite shows a line below its Y
.DEFINE SAT_BAND_STEP 16
.DEFINE SAT_COLUMN_LEFT 52
.DEFINE SAT_Y_WAVE Calm
.DEFINE SAT_COLUMN_STEP 19

.BANK 0 SLOT 0
.INCLUDE "build/data.inc"
.INCLUDE "../sega-z80-common/mode4.asm"
.INCLUDE "../sega-z80-common/psg.asm"
.INCLUDE "../sega-z80-common/busy.asm"
