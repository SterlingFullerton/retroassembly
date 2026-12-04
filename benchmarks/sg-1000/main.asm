; RetroAssembly's SG-1000 stress test: a steady, heavy load for measuring how well a device runs SG-1000 games, in
; a calm evening scene of hills, flowers and floating lanterns. The TMS9918 VDP has no scroll registers and no line
; interrupt, so SG-1000 games move their backgrounds by rewriting the tile map: every frame this sends 18 rows of it
; (unchanged, as the hills hold still; whole-tile steps would jerk), moves all 32 sprites, 4 to a line in bands,
; rewrites four tiles' patterns in all three parts of the screen, and plays all four sound channels. Between frames
; the Z80 keeps working. Same every frame, forever
.MEMORYMAP
  DEFAULTSLOT 0
  SLOT 0 START $0000 SIZE $8000
  SLOT 1 START $C000 SIZE $0400   ; the SG-1000's 1 KB of RAM
.ENDME

.ROMBANKMAP
  BANKSTOTAL 1
  BANKSIZE $8000
  BANKS 1
.ENDRO

.DEFINE VDP_DATA $BE
.DEFINE VDP_CTRL $BF
.DEFINE SCROLL_ROWS 18            ; rows 3-20 slide; 21-23 are sent once
.DEFINE SPRITES 32
.DEFINE BAND_TOP 24
.DEFINE BAND_STEP 20
.DEFINE COLUMN_LEFT 16
.DEFINE COLUMN_STEP 56

.RAMSECTION "Variables" SLOT 1
  frame DW
  vblank DB
  workSeed DB
  animSource DW
  Sprites DSB SPRITES*4           ; y, x, pattern, colour
  RowSources DSB SCROLL_ROWS*2    ; where in RowTiles each row's 32 tiles start this frame
  WorkBuffer DSB 16
.ENDS

.BANK 0 SLOT 0
.INCLUDE "build/data.inc"

.ORG $0000
.SECTION "Boot" FORCE
  di
  im 1
  ld sp,$C400
  jp Init
.ENDS

.ORG $0038
.SECTION "Interrupt" FORCE
  push af
  in a,(VDP_CTRL)                 ; acknowledges the frame interrupt
  ld a,1
  ld (vblank),a
  pop af
  ei
  ret
.ENDS

.ORG $0066
.SECTION "Pause" FORCE
  retn
.ENDS

.SECTION "Main" FREE
VdpRegisters:
  .DB $02, $80                    ; Graphics II
  .DB $82, $81                    ; screen off for now, 16 x 16 sprites
  .DB $0E, $82                    ; tile map at $3800
  .DB $FF, $83                    ; colours at $2000
  .DB $03, $84                    ; patterns at $0000
  .DB $76, $85                    ; sprite table at $3B00
  .DB $03, $86                    ; sprite patterns at $1800
  .DB $01, $87                    ; backdrop: black, the night sky
VdpRegistersEnd:

; Each sliding row's speed and direction
RowSpeeds:
  .DB 2, -2, 2, -2, 2, -2, 2, -2, 2, -2, 2, -2, 2, -2, 2, -2, 2, -2
SpriteColors:
  .DB 10, 14, 6, 10, 14, 6, 10, 14   ; dark yellow, grey, dark red: soft on the night sky

; Copies BC bytes from HL to video memory at DE (with the write bit set)
CopyToVram:
  ld a,e
  out (VDP_CTRL),a
  ld a,d
  out (VDP_CTRL),a
- ld a,(hl)
  out (VDP_DATA),a
  inc hl
  dec bc
  ld a,b
  or c
  jr nz,-
  ret

Init:
  in a,(VDP_CTRL)
  ld hl,VdpRegisters
  ld b,VdpRegistersEnd-VdpRegisters
  ld c,VDP_CTRL
  otir
  xor a                           ; clear video memory
  out (VDP_CTRL),a
  ld a,$40
  out (VDP_CTRL),a
  ld bc,$4000
- xor a
  out (VDP_DATA),a
  dec bc
  ld a,b
  or c
  jr nz,-
  ; The same 256 patterns and colours in each third of the screen
  ld de,$4000
  ld hl,Patterns
  ld bc,2048
  call CopyToVram
  ld de,$4800
  ld hl,Patterns
  ld bc,2048
  call CopyToVram
  ld de,$5000
  ld hl,Patterns
  ld bc,2048
  call CopyToVram
  ld de,$6000
  ld hl,Colors
  ld bc,2048
  call CopyToVram
  ld de,$6800
  ld hl,Colors
  ld bc,2048
  call CopyToVram
  ld de,$7000
  ld hl,Colors
  ld bc,2048
  call CopyToVram
  ld de,$4000+$1800
  ld hl,SpritePatterns
  ld bc,4*32
  call CopyToVram
  ld de,$4000+$3800               ; the text and every row, unslid
  ld hl,TopRows
  ld bc,96
  call CopyToVram
  ld de,$4000+$3800+96
  ld hl,RowTiles
  ld b,21
- push bc
  push hl
  ld bc,32
  call CopyToVram
  pop hl
  ld bc,64
  add hl,bc
  ld a,e
  add a,32
  ld e,a
  jr nc,+
  inc d
+ pop bc
  djnz -

  ; Each sprite's pattern and colour, which stay: one of four balls, staggered from band to band
  ld hl,Sprites+2
  ld c,0
- ld a,c
  rrca
  rrca
  add a,c
  and 3
  add a,a
  add a,a                         ; 16 x 16 sprites take patterns in fours
  ld (hl),a
  inc hl
  ld a,c
  and 7
  push hl
  ld e,a
  ld d,0
  ld hl,SpriteColors
  add hl,de
  ld a,(hl)
  pop hl
  ld (hl),a
  inc hl
  inc hl
  inc hl
  inc c
  ld a,c
  cp SPRITES
  jr nz,-

  ld hl,0
  ld (frame),hl
  xor a
  ld (vblank),a
  inc a
  ld (workSeed),a
  call SoundInit
  call Prepare
  call Upload
  ld a,$E2                        ; screen on, frame interrupts, 16 x 16 sprites
  out (VDP_CTRL),a
  ld a,$81
  out (VDP_CTRL),a
  ei

MainLoop:
  ld a,(vblank)
  or a
  jr nz,+
  call BusyWork
  jr MainLoop
+ xor a
  ld (vblank),a
  di
  call Upload
  ei
  call UploadPatterns
  ld hl,(frame)
  inc hl
  ld (frame),hl
  call SoundFrame
  call Prepare
  jr MainLoop

; In the vertical blank: the sprite table and the sliding rows, as fast as the Z80 can send them
Upload:
  ld c,VDP_DATA
  xor a
  out (VDP_CTRL),a
  ld a,$7B                        ; $3B00
  out (VDP_CTRL),a
  ld hl,Sprites
  ld b,SPRITES*4
  otir
  ld a,$60                        ; $3800 + 3 rows
  out (VDP_CTRL),a
  ld a,$78
  out (VDP_CTRL),a
  ld de,RowSources
  ld a,SCROLL_ROWS
- ex de,hl
  ld e,(hl)
  inc hl
  ld d,(hl)
  inc hl
  ex de,hl
  ld b,32
  otir
  dec a
  jr nz,-
  ret

; After the blank, while the screen is drawn: the four animated tiles' patterns in each third, slowly enough for
; the VDP to take them mid-frame
UploadPatterns:
  ld de,$4000+16*8
  call +
  ld de,$4800+16*8
  call +
  ld de,$5000+16*8
+ ld a,e
  out (VDP_CTRL),a
  ld a,d
  out (VDP_CTRL),a
  ld hl,(animSource)
  ld b,32
- ld a,(hl)
  out (VDP_DATA),a
  inc hl
  djnz -
  ret

; Works out the next frame: where each row's tiles start, every sprite's place, the next tile patterns
Prepare:
  ; Row r's 32 tiles start at RowTiles + 64r + (shift x speed & 31). The hills hold still (shift 0): the TMS9918
  ; can only move them a whole tile at a time, which jerks, so the rows are sent unchanged, every frame all the same
  ld c,0
  ld hl,RowSpeeds
  ld de,RowSources
  ld iy,RowTiles
  ld b,SCROLL_ROWS
--
  ld a,(hl)                       ; speed, -2 or 2
  inc hl
  push hl
  push bc
  ld b,a
  bit 7,b
  jr z,+
  neg
+ ld l,a
  xor a
- add a,c
  dec l
  jr nz,-
  bit 7,b
  jr z,+
  neg
+ and 31
  push iy
  pop hl
  add a,l
  ld l,a
  jr nc,+
  inc h
+ ex de,hl
  ld (hl),e
  inc hl
  ld (hl),d
  inc hl
  ex de,hl
  ld bc,64
  add iy,bc
  pop bc
  pop hl
  djnz --

  ; Sprites' heights: band b, column k at BAND_TOP + b x BAND_STEP + wave(frame / 2 + 16k), a slow bob; bands
  ; never overlap and no line has more than the 4 sprites the VDP can show
  ld a,(frame)
  srl a
  ld e,a
  ld d,>Wave8
  ld hl,Sprites
  ld c,BAND_TOP
  ld b,8
--
  push bc
  push de
  ld b,4
- ld a,(de)
  add a,c
  ld (hl),a
  inc hl
  inc hl
  inc hl
  inc hl
  ld a,e
  add a,16
  ld e,a
  djnz -
  pop de
  pop bc
  ld a,c
  add a,BAND_STEP
  ld c,a
  djnz --

  ; Across: column k at COLUMN_LEFT + k x COLUMN_STEP + wave(frame / 2 + 8 x sprite)
  ld a,(frame)
  srl a
  ld e,a
  ld hl,Sprites+1
  ld b,8
--
  push bc
  ld c,COLUMN_LEFT
  ld b,4
- ld a,(de)
  add a,c
  ld (hl),a
  inc hl
  inc hl
  inc hl
  inc hl
  ld a,e
  add a,8
  ld e,a
  ld a,c
  add a,COLUMN_STEP
  ld c,a
  djnz -
  pop bc
  djnz --

  ; The flowers' next patterns: AnimPatterns + (frame / 8 & 7) x 32, a slow sway; sent every frame all the same
  ld a,(frame)
  rrca
  rrca
  rrca
  and 7
  add a,a
  add a,a
  add a,a
  add a,a
  add a,a
  ld l,a
  ld h,0
  ld de,AnimPatterns
  add hl,de
  ld (animSource),hl
  ret
.ENDS

.INCLUDE "../sega-z80-common/psg.asm"
.INCLUDE "../sega-z80-common/busy.asm"
