; RetroAssembly's Master System stress test: a steady, heavy load for measuring how well a device runs Master System
; games. What it does is in ../sega-z80-common/mode4.asm; this file sets the console and the screen's layout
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
  REGIONCODE 4            ; Master System, export
  RESERVEDSPACE $FF, $FF
.ENDSMS

; Text in rows 0 and 1, kept still by the VDP's lock on those rows' horizontal scroll (register 0, bit 6)
.DEFINE VDP_REGISTER_0 $76
.DEFINE SAT_BAND_TOP 22
.DEFINE SAT_BAND_STEP 21
.DEFINE SAT_COLUMN_LEFT 12
.DEFINE SAT_Y_WAVE Wave2
.DEFINE SAT_COLUMN_STEP 30

.BANK 0 SLOT 0
.INCLUDE "build/data.inc"
.INCLUDE "../sega-z80-common/mode4.asm"
.INCLUDE "../sega-z80-common/psg.asm"
.INCLUDE "../sega-z80-common/busy.asm"
