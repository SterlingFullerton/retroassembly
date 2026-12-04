; The Master System and Game Gear stress tests, which share the same VDP (its mode 4) and differ only in what the
; screen shows and how colours are written. A calm evening scene: a sky shading towards the horizon, far and near
; hills drifting at their own pace, flowers swaying, lanterns bobbing. Each frame: all 64 sprites move, 8 to a line
; in bands; a line interrupt on every line sets the next line's horizontal scroll and recolours colour 0 (the sky);
; four tiles are rewritten and a row of the tile map is replaced; all four sound channels play. Between frames the
; Z80 keeps working. Same every frame, forever.
;
; The including file defines GAMEGEAR or not, and the layout: SAT_BAND_TOP, SAT_BAND_STEP, SAT_COLUMN_LEFT,
; SAT_COLUMN_STEP, SAT_Y_WAVE (Wave2 for a bob, Calm for none), VDP_REGISTER_0, and, for the Game Gear,
; TEXT_LINE_FIRST and TEXT_LINE_COUNT (lines with no scroll)

.DEFINE VDP_DATA $BE
.DEFINE VDP_CTRL $BF
.DEFINE VDP_VCOUNTER $7E
.DEFINE HSCROLL_ENTRIES 200

.IFDEF GAMEGEAR
.DEFINE PALETTE_BYTES 64
.ELSE
.DEFINE PALETTE_BYTES 32
.ENDIF

.RAMSECTION "Scroll table" SLOT 1 ALIGN 256
  HScroll DSB 512         ; one horizontal scroll a line, read by the line interrupt: two pages, one shown while
                          ; the next frame's is written
.ENDS

.RAMSECTION "Variables" SLOT 1
  frame DW
  vblank DB
  workSeed DB
  scrollPage DB           ; the page of HScroll the next frame shows, once Prepare has finished it
  shownPage DB            ; the page being shown
  colorPhase DB           ; where in Gradient the next frame's line colours start
  animSource DW
  rowAddress DW
  rowSource DW
  streamRow DB
  nearScroll DB
  SpriteY DSB 64
  SpriteXN DSB 128
  WorkBuffer DSB 16
.ENDS

.BANK 0 SLOT 0
.ORG $0000
.SECTION "Boot" FORCE
  di
  im 1
  ld sp,$DFF0
  jp Init
.ENDS

; Both interrupts. The main program never uses the second register set, so the interrupt keeps its own there: C' the
; VDP's control port, H' the scroll table's page, D' the colour table's page, B' the frame's place in the colours
.ORG $0038
.SECTION "Interrupt" FORCE
  jp Interrupt
.ENDS

.ORG $0066
.SECTION "Pause" FORCE
  retn
.ENDS

.SECTION "Main" FREE
; Each line's settings are found from the line the VDP is on, so a late interrupt never puts the rest out of step
Interrupt:
  ex af,af'
  exx
  in a,(c)                ; reading the status acknowledges the interrupt; bit 7 means a new frame
  jp m,FrameInterrupt
  in a,(VDP_VCOUNTER)
  ld l,a
  ld a,(hl)               ; the next line's horizontal scroll, into register 8
  out (c),a
  ld a,$88
  out (c),a
  xor a                   ; and colour 0
  out (c),a
  ld a,$C0
  out (c),a
  ld a,l
  add a,b
.IFDEF GAMEGEAR
  add a,a                 ; the Game Gear's colours are two bytes
  ld e,a
  ld a,(de)
  out (VDP_DATA),a
  inc e
.ELSE
  ld e,a
.ENDIF
  ld a,(de)
  out (VDP_DATA),a
  exx
  ex af,af'
  ei
  ret

FrameInterrupt:
  ld a,(scrollPage)       ; the last finished page
  ld h,a
  ld (shownPage),a
  ld a,(colorPhase)
  ld b,a
  ld a,1
  ld (vblank),a
  exx
  ex af,af'
  ei
  ret

VdpRegisters:
  .DB VDP_REGISTER_0, $80 ; mode 4, line interrupts
  .DB $82, $81            ; screen off for now, 8 x 16 sprites
  .DB $FF, $82            ; tile map at $3800
  .DB $FF, $83, $FF, $84
  .DB $FF, $85            ; sprite table at $3F00
  .DB $FF, $86            ; sprite tiles from $2000
  .DB $00, $87            ; border: sprite colour 0
  .DB $00, $88, $00, $89
  .DB $00, $8A            ; a line interrupt every line
VdpRegistersEnd:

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
  xor a                   ; clear video memory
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
  xor a                   ; colours
  out (VDP_CTRL),a
  ld a,$C0
  out (VDP_CTRL),a
  ld hl,Palette
  ld b,PALETTE_BYTES
  ld c,VDP_DATA
  otir
  ld de,$4000+SCENE_TILE*32 ; the hills (tile 0, the sky, is already clear)
  ld hl,SceneTiles
  ld bc,SCENE_TILES*32
  call CopyToVram
  ld de,$4000+16*32
  ld hl,AnimFrames
  ld bc,4*32
  call CopyToVram
  ld de,$4000+32*32
  ld hl,FontTiles
  ld bc,15*32
  call CopyToVram
  ld de,$4000+$2000
  ld hl,SpriteTiles
  ld bc,8*32
  call CopyToVram
  ld de,$4000+$3800
  ld hl,NameTable
  ld bc,32*24*2
  call CopyToVram

  ; Each sprite's tile, which stays: one of four capsules, staggered from band to band
  ld hl,SpriteXN+1
  ld c,0                  ; sprite number
- ld a,c
  rrca
  rrca
  rrca
  add a,c                 ; + band
  and 3
  add a,a                 ; 8 x 16 sprites take tiles in pairs
  ld (hl),a
  inc hl
  inc hl
  inc c
  ld a,c
  cp 64
  jr nz,-

  ld hl,0
  ld (frame),hl
  xor a
  ld (vblank),a
  ld (streamRow),a
  inc a
  ld (workSeed),a
  ld a,>HScroll+1         ; so the first Prepare fills the first page
  ld (shownPage),a
  call SoundInit
  call Prepare
  ld a,(scrollPage)
  ld (shownPage),a
  exx
  ld c,VDP_CTRL
  ld h,a
  ld d,>Gradient
  ld b,0
  exx
  call Upload
  ld a,$E2                ; screen on, frame interrupts, 8 x 16 sprites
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
  ld hl,(frame)
  inc hl
  ld (frame),hl
  call SoundFrame
  call Prepare
  jr MainLoop

; In the vertical blank: the sprite table, four tiles and one row of the tile map, as Prepare left them
Upload:
  ld c,VDP_DATA
  xor a
  out (VDP_CTRL),a
  ld a,$7F                ; $3F00
  out (VDP_CTRL),a
  ld hl,SpriteY
  ld b,64
  otir
  ld a,$80
  out (VDP_CTRL),a
  ld a,$7F                ; $3F80
  out (VDP_CTRL),a
  ld hl,SpriteXN
  ld b,128
  otir
  xor a
  out (VDP_CTRL),a
  ld a,$42                ; tile 16
  out (VDP_CTRL),a
  ld hl,(animSource)
  ld b,128
  otir
  ld hl,(rowAddress)
  ld a,l
  out (VDP_CTRL),a
  ld a,h
  out (VDP_CTRL),a
  ld hl,(rowSource)
  ld b,64
  otir
  ret

; Works out the next frame: every line's scroll, every sprite's place, which tiles and row to send
Prepare:
  ; Every line's scroll: the sky and far hills (above SPLIT_LINE) drift a pixel every 4 frames, the near hills one
  ; every 2, a slow parallax. Written into the page not being shown, which the next frame takes up only once it is
  ; finished, so a frame never shows half of one
  ld hl,(frame)
  srl h
  rr l
  ld a,l
  ld (nearScroll),a
  srl h
  rr l
  ld c,l                  ; frame / 4
  ld a,(shownPage)
  xor 1
  ld h,a
  ld l,0
  ld b,SPLIT_LINE/8
- .REPT 8
  ld (hl),c
  inc l
  .ENDR
  djnz -
  ld a,(nearScroll)
  ld c,a
  ld b,(HSCROLL_ENTRIES-SPLIT_LINE)/8
- .REPT 8
  ld (hl),c
  inc l
  .ENDR
  djnz -
.IFDEF TEXT_LINE_FIRST
  ld l,TEXT_LINE_FIRST
  ld b,TEXT_LINE_COUNT
  xor a
- ld (hl),a
  inc l
  djnz -
.ENDIF
  ld a,h
  ld (scrollPage),a

  ld hl,(frame)           ; the sky's colours move a line every 8 frames
  srl h
  rr l
  srl h
  rr l
  srl h
  rr l
  ld a,l
  ld (colorPhase),a

  ; Sprites' heights: band b, column k at SAT_BAND_TOP + b * SAT_BAND_STEP + wave(frame / 2 + 16k), so bands
  ; never overlap and no line has more than the 8 sprites the VDP can show
  ld a,(frame)
  srl a
  ld e,a
  ld d,>SAT_Y_WAVE
  ld hl,SpriteY
  ld c,SAT_BAND_TOP
  ld b,8
--
  push bc
  push de
  ld b,8
- ld a,(de)
  add a,c
  ld (hl),a
  inc hl
  ld a,e
  add a,16
  ld e,a
  djnz -
  pop de
  pop bc
  ld a,c
  add a,SAT_BAND_STEP
  ld c,a
  djnz --

  ; Across: column k at SAT_COLUMN_LEFT + k * SAT_COLUMN_STEP + wave(frame / 2 + 8 x sprite), a slow bob
  ld a,(frame)
  srl a
  ld e,a
  ld d,>Wave2
  ld hl,SpriteXN
  ld b,8
--
  push bc
  ld c,SAT_COLUMN_LEFT
  ld b,8
- ld a,(de)
  add a,c
  ld (hl),a
  inc hl
  inc hl
  ld a,e
  add a,8
  ld e,a
  ld a,c
  add a,SAT_COLUMN_STEP
  ld c,a
  djnz -
  pop bc
  djnz --

  ; The flowers' next frame: AnimFrames + (frame / 8 & 7) x 128, a slow sway; sent every frame all the same
  ld a,(frame)
  rrca
  rrca
  rrca
  and 7
  ld h,a
  ld l,0
  srl h
  rr l
  ld de,AnimFrames
  add hl,de
  ld (animSource),hl

  ; The next row of the tile map to replace (sent every frame), and with which of the four stream rows
  ld a,(streamRow)
  inc a
  cp STREAM_ROWS
  jr c,+
  xor a
+ ld (streamRow),a
  add a,a                 ; every other row, so the lattice's checkerboard stays in step
  add a,STREAM_FIRST
  ld l,a
  ld h,0
  add hl,hl
  add hl,hl
  add hl,hl
  add hl,hl
  add hl,hl
  add hl,hl
  ld de,$4000+$3800
  add hl,de
  ld (rowAddress),hl
  ld a,(frame)            ; a new stream row every 64 frames: each row changes about once a second
  rlca
  rlca
  and 3
  ld h,a
  ld l,0
  srl h
  rr l
  srl h
  rr l                    ; x 64
  ld de,StreamRows
  add hl,de
  ld (rowSource),hl
  ret
.ENDS
