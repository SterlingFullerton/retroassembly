; RetroAssembly's Game Boy and Game Boy Color stress test, assembled with RGBDS. gb/stress.asm includes it with
; CGB set to 0, gbc/stress.asm with CGB set to 1.
;
; Every frame, without ever halting:
; - 40 sprites, 8x16, in four rows of ten, the most the hardware draws on a line
; - the background scrolls slowly in a gentle wave: an interrupt in every line's horizontal blank sets its scroll and
;   its palette (fixed bands, so nothing flashes)
; - all four sound channels play
; - the window shows the title over the bottom of the screen
; On the Game Boy Color it also runs at double speed, changes a background colour on every line, colours each
; background tile from VRAM bank 1, and copies 2 KB into VRAM by HDMA in the horizontal blanks.
; Between frames the CPU keeps working (a random-number loop that writes to memory), so emulators can't skip it as idle.

DEF rP1 EQU $FF00
DEF rIF EQU $FF0F
DEF rNR10 EQU $FF10
DEF rNR11 EQU $FF11
DEF rNR12 EQU $FF12
DEF rNR13 EQU $FF13
DEF rNR14 EQU $FF14
DEF rNR21 EQU $FF16
DEF rNR22 EQU $FF17
DEF rNR23 EQU $FF18
DEF rNR24 EQU $FF19
DEF rNR30 EQU $FF1A
DEF rNR31 EQU $FF1B
DEF rNR32 EQU $FF1C
DEF rNR33 EQU $FF1D
DEF rNR34 EQU $FF1E
DEF rNR41 EQU $FF20
DEF rNR42 EQU $FF21
DEF rNR43 EQU $FF22
DEF rNR44 EQU $FF23
DEF rNR50 EQU $FF24
DEF rNR51 EQU $FF25
DEF rNR52 EQU $FF26
DEF WAVE_RAM EQU $FF30
DEF rLCDC EQU $FF40
DEF rSTAT EQU $FF41
DEF rSCY EQU $FF42
DEF rSCX EQU $FF43
DEF rLY EQU $FF44
DEF rDMA EQU $FF46
DEF rBGP EQU $FF47
DEF rOBP0 EQU $FF48
DEF rOBP1 EQU $FF49
DEF rWY EQU $FF4A
DEF rWX EQU $FF4B
DEF rKEY1 EQU $FF4D
DEF rVBK EQU $FF4F
DEF rHDMA1 EQU $FF51
DEF rHDMA2 EQU $FF52
DEF rHDMA3 EQU $FF53
DEF rHDMA4 EQU $FF54
DEF rHDMA5 EQU $FF55
DEF rBCPS EQU $FF68
DEF rBCPD EQU $FF69
DEF rOCPS EQU $FF6A
DEF rOCPD EQU $FF6B
DEF rIE EQU $FFFF

; Tiles, all from $8000: the font is 0 to 63 (ASCII 32 to 95), then the background's (64 to 71, see font.py), then
; the 8x16 ball
DEF TILE_BG EQU 64
DEF TILE_BALL EQU 72
DEF WINDOW_TOP EQU 120

SECTION "vblank vector", ROM0[$40]
	jp VBlank

SECTION "stat vector", ROM0[$48]
	jp Stat

SECTION "entry", ROM0[$100]
	nop
	jp Start
	ds $150 - @, 0          ; the header, which rgbfix fills in

SECTION "main", ROM0[$150]
Start:
	di
	ld sp, $E000
IF CGB
	; Double speed, as demanding Game Boy Color games run
	ld a, 1
	ldh [rKEY1], a
	xor a
	ldh [rIE], a
	ld a, $30
	ldh [rP1], a
	stop
ENDC
.waitVBlank
	ldh a, [rLY]
	cp 144
	jr c, .waitVBlank
	xor a
	ldh [rLCDC], a

	; Font, background and ball tiles
	ld hl, $8000
	ld de, Font
	ld bc, FontEnd - Font
	call Copy
	ld de, Tiles
	ld bc, TilesEnd - Tiles
	call Copy

	; The background: soft bands joined by gentle hills, the same across each row
	ld hl, $9800
	ld c, 0                 ; row
.mapRow
	ld b, 0                 ; column
.mapColumn
	ld a, c
	and 3
	add a
	ld e, a
	ld a, b
	and 1
	add e                   ; (row mod 4) * 2 + column mod 2
	ld e, a
	ld d, 0
	push hl
	ld hl, BandTiles
	add hl, de
	ld a, [hl]
	pop hl
	ld [hl+], a
	inc b
	ld a, b
	cp 32
	jr nz, .mapColumn
	inc c
	ld a, c
	cp 32
	jr nz, .mapRow

	; The window: blank, then the title
	ld hl, $9C00
	ld bc, 32 * 4
	xor a
	call Fill
	ld hl, $9C00 + 3
	ld de, Title1
	call PrintText
IF CGB
	ld hl, $9C20 + 3
	ld de, Title2
	call PrintText
	ld hl, $9C40 + 4
	ld de, Title3
	call PrintText
ELSE
	ld hl, $9C20 + 6
	ld de, Title2
	call PrintText
	ld hl, $9C40 + 4
	ld de, Title3
	call PrintText
ENDC

IF CGB
	; Attributes in VRAM bank 1: each band of four rows in its palette, 0 to 3 and back; the window in palette 7
	ld a, 1
	ldh [rVBK], a
	ld hl, $9800
	ld c, 0                 ; row
.attributeRow
	ld a, c
	srl a
	srl a
	and 7
	ld e, a
	ld d, 0
	push hl
	ld hl, BandPalettes
	add hl, de
	ld a, [hl]
	pop hl
	ld b, 32
.attribute
	ld [hl+], a
	dec b
	jr nz, .attribute
	inc c
	ld a, c
	cp 32
	jr nz, .attributeRow
	ld hl, $9C00
	ld bc, 32 * 4
	ld a, 7
	call Fill
	; Palettes
	ld a, $80
	ldh [rBCPS], a
	ld hl, BgPalettes
	ld b, 64
.bgPalettes
	ld a, [hl+]
	ldh [rBCPD], a
	dec b
	jr nz, .bgPalettes
	ld a, $80
	ldh [rOCPS], a
	ld hl, ObjPalettes
	ld b, 64
.objPalettes
	ld a, [hl+]
	ldh [rOCPD], a
	dec b
	jr nz, .objPalettes
	; HDMA writes to bank 1 from here on, the bank selected
ENDC

	; Sprites: the OAM copy in WRAM, and the DMA routine in HRAM
	ld hl, ShadowOAM
	ld bc, 160
	xor a
	call Fill
	ld hl, hDMA
	ld de, DmaRoutine
	ld bc, DmaRoutineEnd - DmaRoutine
	call Copy

	; Sound on, all channels to both sides
	ld a, $80
	ldh [rNR52], a
	ld a, $77
	ldh [rNR50], a
	ld a, $FF
	ldh [rNR51], a
	xor a
	ldh [rNR30], a
	ld hl, WAVE_RAM
	ld de, Wave
	ld bc, 16
	call Copy

	xor a
	ldh [hFrame], a
	ldh [hHalf], a
	ldh [hVBlankDone], a
	ld a, $D0
	ldh [rBGP], a
	ld a, $84               ; balls: light grey, white highlight, dark grey edge
	ldh [rOBP0], a
	ld a, $D8               ; and a shade darker
	ldh [rOBP1], a
	xor a
	ldh [rSCX], a
	ldh [rSCY], a
	ld a, WINDOW_TOP
	ldh [rWY], a
	ld a, 7
	ldh [rWX], a
	ld a, $08               ; an interrupt at every horizontal blank
	ldh [rSTAT], a
	xor a
	ldh [rIF], a
	ld a, $03               ; vertical blank and LCD status
	ldh [rIE], a
	; LCD on: window from $9C00, tiles from $8000, 8x16 sprites, background from $9800
	ld a, $F7
	ldh [rLCDC], a
	ld hl, $C200
	ld bc, $ACE1
	ei

Main:
	; Work until the vertical blank: a random-number generator writing into WRAM, never idle
.work
	ld a, b
	rra
	ld a, c
	rra
	xor b
	ld b, a
	ld a, c
	rla
	xor b
	ld c, a
	ld [hl+], a
	ld a, h                 ; within $C200-$C3FF
	and $01
	or $C2
	ld h, a
	ldh a, [hVBlankDone]
	and a
	jr z, .work
	xor a
	ldh [hVBlankDone], a
	push bc
	push hl
	call MoveSprites
	pop hl
	pop bc
	jr Main

; Places the 40 sprites for the next frame: rows of ten at the same height, bobbing, each sprite swaying
MoveSprites:
	ld hl, ShadowOAM
	ld c, 0                 ; sprite
	ld d, 0                 ; row
.row
	; Y: the row's base, plus a slow bob from the sine table
	ldh a, [hFrame]
	ld e, a
	ld a, d
	swap a
	add a
	add a                   ; row * 64
	add e
	push hl
	ld l, a
	ld h, HIGH(Sine)
	ld a, [hl]
	pop hl
	srl a
	srl a
	srl a
	srl a                   ; 0..15
	ld e, a
	ld a, d
	ld b, a
	add a
	add b
	add a
	add a
	add a                   ; row * 24
	add e
	add 16 + 4
	ld e, a                 ; the row's Y
	ld b, 0                 ; column
.column
	ld a, e
	ld [hl+], a
	; X: 16 apart, swaying
	ldh a, [hFrame]
	push hl
	ld l, a
	ld a, b
	swap a
	add l
	ld l, a
	ld h, HIGH(Sine)
	ld a, [hl]
	pop hl
	swap a
	and $07                 ; 0..7
	push de
	ld d, a
	ld a, b
	swap a                  ; column * 16
	add d
	add 6
	pop de
	ld [hl+], a
	ld a, TILE_BALL
	ld [hl+], a
IF CGB
	ld a, c
	and 7                   ; palette
ELSE
	ld a, d
	and 1
	swap a                  ; OBP0 or OBP1 by row
ENDC
	ld [hl+], a
	inc c
	inc b
	ld a, b
	cp 10
	jr nz, .column
	inc d
	ld a, d
	cp 4
	jr nz, .row
	ret

VBlank:
	push af
	push bc
	push de
	push hl
	ld a, HIGH(ShadowOAM)
	call hDMA
	ldh a, [hFrame]
	inc a
	ldh [hFrame], a
	ld b, a
	and 1                   ; the wave moves a step every other frame
	jr nz, .scroll
	ldh a, [hHalf]
	inc a
	ldh [hHalf], a
.scroll
	ld a, b
	and 3                   ; the background scrolls down a pixel every four frames
	jr nz, .scrolled
	ldh a, [rSCY]
	inc a
	ldh [rSCY], a
.scrolled
	; Line 0's scroll and colour, as the line interrupts work them out for the lines after it (each line's from
	; the line before), so the top line matches the rest
	ldh a, [hHalf]
	dec a
	ld l, a
	ld h, HIGH(Sine)
	ld a, [hl]
	swap a
	and $0F
	ldh [rSCX], a
IF CGB
	ld h, HIGH(RainbowLow)
	ld a, $80
	ldh [rBCPS], a
	ld a, [hl]
	ldh [rBCPD], a
	inc h
	ld a, [hl]
	ldh [rBCPD], a
ENDC
IF CGB
	; 2 KB from ROM to VRAM bank 1, 16 bytes in each horizontal blank
	ld a, HIGH(Sine)
	ldh [rHDMA1], a
	xor a
	ldh [rHDMA2], a
	ld a, $08
	ldh [rHDMA3], a
	xor a
	ldh [rHDMA4], a
	ld a, $80 | 127
	ldh [rHDMA5], a
ENDC
	call Sound
	ld a, 1
	ldh [hVBlankDone], a
	pop hl
	pop de
	pop bc
	pop af
	reti

; Each horizontal blank: the next line's scroll from the wave, its palette by band, and on the Game Boy Color one
; background colour from a rainbow
Stat:
	push af
	push hl
	ldh a, [rLY]
	ld l, a
	ldh a, [hHalf]
	add l
	ld h, HIGH(Sine)
	ld l, a
	ld a, [hl]
	swap a
	and $0F                 ; a gentle wave, 0-15 pixels
	ldh [rSCX], a
IF CGB
	ld h, HIGH(RainbowLow)
	ld a, $80
	ldh [rBCPS], a
	ld a, [hl]
	ldh [rBCPD], a
	inc h
	ld a, [hl]
	ldh [rBCPD], a
ENDC
	ldh a, [rLY]
	ld l, a
	ld h, HIGH(BgpTable)
	ld a, [hl]
	ldh [rBGP], a
	pop hl
	pop af
	reti

; A note on every channel, each at its own pace
Sound:
	ldh a, [hFrame]
	ld b, a
	and 15
	jr nz, .pulse2
	; Pulse 1, with a sweep up, every 16 frames
	ld a, b
	swap a
	and 7
	add a
	ld e, a
	ld d, 0
	ld hl, Notes
	add hl, de
	ld a, $16
	ldh [rNR10], a
	ld a, $80
	ldh [rNR11], a
	ld a, $F3
	ldh [rNR12], a
	ld a, [hl+]
	ldh [rNR13], a
	ld a, [hl]
	or $80
	ldh [rNR14], a
.pulse2
	ld a, b
	and 7
	cp 4
	jr nz, .wave
	; Pulse 2 every 8 frames
	ld a, b
	rrca
	rrca
	rrca
	and 7
	xor 5
	add a
	ld e, a
	ld d, 0
	ld hl, Notes
	add hl, de
	ld a, $40
	ldh [rNR21], a
	ld a, $C2
	ldh [rNR22], a
	ld a, [hl+]
	ldh [rNR23], a
	ld a, [hl]
	or $80
	ldh [rNR24], a
.wave
	ld a, b
	and 31
	jr nz, .noise
	; The wave channel's bass every 32 frames, held
	ld a, $80
	ldh [rNR30], a
	xor a
	ldh [rNR31], a
	ld a, $20
	ldh [rNR32], a
	bit 5, b
	ld hl, 1547             ; C3
	jr z, .bass
	ld hl, 1379             ; G2
.bass
	ld a, l
	ldh [rNR33], a
	ld a, h
	or $80
	ldh [rNR34], a
.noise
	ld a, b
	and 3
	ret nz
	; Noise every 4 frames
	xor a
	ldh [rNR41], a
	ld a, $A1
	ldh [rNR42], a
	ld a, b
	and 4
	add a
	add $32
	ldh [rNR43], a
	ld a, $80
	ldh [rNR44], a
	ret

; Copies BC bytes from DE to HL
Copy:
	ld a, [de]
	ld [hl+], a
	inc de
	dec bc
	ld a, b
	or c
	jr nz, Copy
	ret

; Fills BC bytes at HL with A
Fill:
	ld d, a
.loop
	ld a, d
	ld [hl+], a
	dec bc
	ld a, b
	or c
	jr nz, .loop
	ret

; Writes the zero-ended text at DE to the map at HL
PrintText:
	ld a, [de]
	and a
	ret z
	sub 32
	ld [hl+], a
	inc de
	jr PrintText

DmaRoutine:
	ldh [rDMA], a
	ld a, 40
.wait
	dec a
	jr nz, .wait
	ret
DmaRoutineEnd:

; The background's tiles by (row mod 4, column mod 2), and each band's palette by (row / 4) mod 8
BandTiles:
	db TILE_BG, TILE_BG, TILE_BG + 2, TILE_BG + 3, TILE_BG + 1, TILE_BG + 1, TILE_BG + 6, TILE_BG + 7
BandPalettes:
	db 0, 1, 2, 3, 3, 2, 1, 0

Title1:
	db "RETROASSEMBLY", 0
IF CGB
Title2:
	db "GAME BOY COLOR", 0
ELSE
Title2:
	db "GAME BOY", 0
ENDC
Title3:
	db "STRESS TEST", 0

; Pulse frequencies: C5 D5 E5 F5 G5 A5 B5 C6
Notes:
	dw 1797, 1825, 1849, 1860, 1881, 1899, 1915, 1923

Wave:
	db $01, $23, $45, $67, $89, $AB, $CD, $EF, $FE, $DC, $BA, $98, $76, $54, $32, $10

Font:
	INCLUDE "build/font.inc"
FontEnd:

Tiles:
	; The ball, 8x16
	db $3C, $00, $7E, $00, $FF, $30, $FF, $78, $FF, $78, $FF, $30, $FF, $00, $FF, $00
	db $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FF, $81, $FF, $C3, $7E, $7E, $3C, $3C
TilesEnd:

IF CGB
; Soft colours: background palettes 0-3 are the bands' dusk blues, darker to lighter (colour 0 of palette 0, behind
; nothing, changes every line), 7 the title; the sprites are pastels
BgPalettes:
	dw $4169, $4169, $45AB, $3528
	dw $4169, $49CC, $4E0D, $3528
	dw $4169, $522F, $5650, $3528
	dw $4169, $5671, $5A93, $3528
	dw $0000, $0000, $0000, $0000
	dw $0000, $0000, $0000, $0000
	dw $0000, $0000, $0000, $0000
	dw $20C5, $0000, $0000, $6B38
ObjPalettes:
	dw $0000, $4ADB, $635D, $3613
	dw $0000, $5314, $679A, $3A2F
	dw $0000, $6AB7, $775B, $4DF1
	dw $0000, $4F1A, $679D, $3633
	dw $0000, $6EF3, $7779, $4E2E
	dw $0000, $5A9A, $6B3D, $41D3
	dw $0000, $6333, $6F99, $464E
	dw $0000, $5B3B, $6B9D, $4253
ENDC

SECTION "sine", ROM0, ALIGN[8]
Sine:
	INCLUDE "build/sine.inc"

; BGP for each line: two soft bands, then the window's palette
SECTION "bgp table", ROM0, ALIGN[8]
BgpTable:
FOR LINE, 256
	IF LINE >= WINDOW_TOP - 1
		db $02                  ; the title: white on dark grey
	ELIF LINE < 60
		db $D0                  ; white and light grey
	ELSE
		db $E4                  ; light and dark grey
	ENDC
ENDR

IF CGB
SECTION "rainbow", ROM0, ALIGN[8]
RainbowLow:
	INCLUDE "build/rainbow.inc"
ENDC

SECTION "oam", WRAM0[$C000]
ShadowOAM:
	ds 160

SECTION "hram", HRAM[$FF80]
hDMA:
	ds DmaRoutineEnd - DmaRoutine
hFrame:
	ds 1
hVBlankDone:
	ds 1
hHalf:
	ds 1
