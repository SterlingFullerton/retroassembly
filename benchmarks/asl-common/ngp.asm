; RetroAssembly's Neo Geo Pocket and Neo Geo Pocket Color stress test, assembled with asl. ngp/stress.asm includes
; it with COLOR set to 0, ngpc/stress.asm with COLOR set to 1.
;
; Every frame, never halting:
; - all 64 sprites, in eight rows of eight, moving
; - scroll plane 2 scrolls slowly in a gentle wave: timer 0 counts horizontal blanks and interrupts on every line to set the next
;   line's scroll, a colour (a shade in black and white) and a sample on the DAC
; - the Z80 runs a sound driver for the T6W28's three tone channels and noise, and works between notes
; - scroll plane 1 shows the title
; Between frames the TLCS-900H keeps working (a random-number loop writing to RAM), so it never sits idle.

	cpu	96c141
	maxmode	on
	supmode	on
	page	0

; RAM, ours from 4000h
Work		equ	4000h		; 4000h-4FFFh: the random-number loop's output
Frame		equ	5000h
VBlankDone	equ	5001h
Half		equ	5002h		; the frame / 2
; The BIOS's table of interrupt handlers
VectorVBlank	equ	6FCCh
VectorTimer0	equ	6FD4h

TILE_BG		equ	64
TILE_BALL	equ	68
TILE_BLANK	equ	69

	org	200000h
; Cartridge header
	db	" LICENSED BY SNK CORPORATION"
	dd	Start
	dw	0			; software ID
	db	0			; version
	if	COLOR
	db	10h			; colour
	db	"RA STRESS NC"
	else
	db	00h			; black and white
	db	"RA STRESS NG"
	endif
	db	0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0

Start:
	di
	ld	xsp, 6C00h
	ldw	(0B8h), 0AAAAh		; sound chip and Z80 off while we set up
	ld	(6Fh), 4Eh		; the watchdog

	; Video: interrupts on, the whole screen, plane 1 in front
	ld	(8000h), 0C0h
	ld	(8002h), 0
	ld	(8003h), 0
	ld	(8004h), 160
	ld	(8005h), 152
	ld	(8012h), 0
	ld	(8020h), 0
	ld	(8021h), 0
	ld	(8030h), 0
	ld	(8032h), 0
	ld	(8033h), 0
	ld	(8034h), 0
	ld	(8035h), 0

	; Tiles: the font, the background patterns and the ball
	ld	xde, 0A000h
	ld	xhl, Font
	ld	bc, FontEnd - Font
	ldir

	; Plane 1 blank (transparent), then the title on the bottom four rows, solid
	ld	xhl, 9000h
	ld	bc, 32 * 32
	ld	wa, TILE_BLANK
.clear:
	ld	(xhl+), wa
	djnz	bc, .clear
	ld	xhl, 9000h + 15 * 32 * 2
	ld	bc, 4 * 32
	ld	wa, 0
.titleRows:
	ld	(xhl+), wa
	djnz	bc, .titleRows
	ld	xhl, 9000h + (15 * 32 + 3) * 2
	ld	xde, Title1
	call	Print
	if	COLOR
	ld	xhl, 9000h + (16 * 32 + 0) * 2
	else
	ld	xhl, 9000h + (16 * 32 + 3) * 2
	endif
	ld	xde, Title2
	call	Print
	ld	xhl, 9000h + (17 * 32 + 4) * 2
	ld	xde, Title3
	call	Print

	; Plane 2: soft bands joined by gentle hills, each band of four rows in its palette, 0 to 3 and back
	ld	xhl, 9800h
	ld	c, 0			; row
.row:
	ld	b, 0			; column
.column:
	ld	a, c
	and	a, 3
	add	a, a
	ld	e, b
	and	e, 1
	add	a, e			; (row mod 4) * 2 + column mod 2
	ld	xiy, BandTiles
	ld	xde, 0
	ld	e, a
	add	xiy, xde
	ld	a, (xiy)
	ld	(xhl+), a
	ld	a, c
	srl	2, a
	and	a, 7
	ld	xiy, BandPalettes
	ld	e, a
	add	xiy, xde
	ld	a, (xiy)		; colour palette in bits 9-12, black and white palette in bit 13
	ld	(xhl+), a
	inc	1, b
	cp	b, 32
	jr	nz, .column
	inc	1, c
	cp	c, 32
	jr	nz, .row

	; Palettes
	if	COLOR
	ld	xde, 8200h
	ld	xhl, Palettes
	ld	bc, PalettesEnd - Palettes
	ldir
	ldw	(83E0h), 0410h		; background colour
	else
	ld	xde, 8100h
	ld	xhl, MonoPalettes
	ld	bc, 24
	ldir
	endif
	ld	(8118h), 80h

	; Sprites: tile, in front, then placed every frame; colour palettes 0-15
	ld	xhl, 8800h
	ld	b, 64
.sprite:
	ldw	(xhl+), 1800h + TILE_BALL
	ldw	(xhl+), 0
	djnz	b, .sprite
	ld	xhl, 8C00h
	ld	a, 0
.spritePalette:
	ld	w, a
	and	w, 15
	ld	(xhl+), w
	inc	1, a
	cp	a, 64
	jr	nz, .spritePalette

	; The Z80's sound driver into its RAM, then the sound chip and Z80 on
	ld	xde, 7000h
	ld	xhl, Z80Driver
	ld	bc, Z80DriverEnd - Z80Driver
	ldir
	ld	(0BCh), 0
	ldw	(0B8h), 5555h

	; Interrupts: vertical blank, and timer 0 counting horizontal blanks, interrupting on every line
	ld	xwa, VBlank
	ld	(VectorVBlank), xwa
	ld	xwa, HBlank
	ld	(VectorTimer0), xwa
	ld	(Frame), 0
	ld	(VBlankDone), 0
	ld	(Half), 0
	ld	(20h), 0		; timers stopped
	ld	(24h), 0		; timer 0 clocked by the horizontal blank
	ld	(22h), 1		; every line
	ld	(71h), 04h		; vertical blank at level 4
	ld	(73h), 05h		; timer 0 at level 5
	ld	(20h), 81h		; prescaler and timer 0 on
	ld	xix, Work
	ld	xbc, 2545F491h
	ei	0

Main:
	; Work until the vertical blank: a xorshift generator writing to RAM
.work:
	ld	xde, xbc
	sll	13, xde
	xor	xbc, xde
	ld	xde, xbc
	srl	16, xde
	srl	1, xde
	xor	xbc, xde
	ld	xde, xbc
	sll	5, xde
	xor	xbc, xde
	ld	(xix+), xbc
	cp	xix, Work + 1000h
	jr	c, .inside
	ld	xix, Work
.inside:
	ld	a, (VBlankDone)
	cp	a, 0
	jr	z, .work
	ld	(VBlankDone), 0
	ld	(6Fh), 4Eh		; the watchdog
	call	MoveSprites
	jr	Main

; Places the 64 sprites: rows of eight, bobbing, each sprite swaying
MoveSprites:
	ld	xhl, 8802h		; the first sprite's X
	ld	c, 0			; row
.row:
	; Y: the row's base, 13 apart, plus a slow bob, above the title
	ld	a, (Frame)
	ld	e, c
	sll	5, e
	add	a, e
	call	SineA
	srl	4, a			; 0..15
	ld	d, a
	ld	a, c
	sll	4, a
	ld	e, c
	add	e, e
	add	e, c
	sub	a, e			; row * 13
	add	a, d
	add	a, 2
	ld	d, a			; the row's Y
	ld	b, 0			; column
.column:
	; X: 20 apart, swaying
	ld	a, (Frame)
	ld	e, b
	sll	4, e
	add	a, e
	add	a, c
	call	SineA
	srl	5, a			; 0..7
	ld	e, a
	ld	a, b
	sll	2, a
	ld	w, a
	sll	2, a
	add	a, w			; column * 20
	add	a, e
	add	a, 2
	ld	(xhl), a		; X
	ld	(xhl + 1), d		; Y
	add	xhl, 4
	inc	1, b
	cp	b, 8
	jr	nz, .column
	inc	1, c
	cp	c, 8
	jr	nz, .row
	ret

; A = the sine table at A
SineA:
	push	xde
	ld	xde, 0
	ld	e, a
	ld	xiy, Sine
	add	xiy, xde
	ld	a, (xiy)
	pop	xde
	ret

VBlank:
	push	xwa
	ld	a, (Frame)
	inc	1, a
	ld	(Frame), a
	ld	(0BCh), a		; tells the Z80 a frame has passed
	and	a, 1			; the wave moves a step every other frame
	jr	nz, .done
	ld	a, (Half)
	inc	1, a
	ld	(Half), a
	and	a, 1			; plane 2 scrolls down a pixel every four frames
	jr	nz, .done
	ld	a, (8035h)
	inc	1, a
	ld	(8035h), a
.done:
	ld	(VBlankDone), 1
	ld	(6Fh), 4Eh		; the watchdog
	pop	xwa
	reti

; Each line: plane 2's scroll for the next line from a wave, a colour or shade, and a DAC sample
HBlank:
	push	xwa
	push	xhl
	ld	a, (8009h)		; the line
	ld	w, a
	add	a, (Half)
	ld	xhl, 0
	ld	l, a
	add	xhl, Sine
	ld	a, (xhl)
	srl	2, a
	ld	(0A2h), a		; DAC, left and right
	ld	(0A3h), a
	srl	2, a
	ld	(8034h), a		; plane 2 X: a gentle wave, 0-15 pixels
	if	COLOR
	ld	xhl, 0
	ld	l, w
	add	l, (Half)
	add	xhl, xhl
	add	xhl, Rainbow
	ld	wa, (xhl)
	ld	(8302h), wa		; plane 2, palette 0, colour 1
	else
	ld	a, w
	srl	6, a
	and	a, 1
	inc	1, a
	ld	(8111h), a		; plane 2, palette 0, shade 1: light grey, a shade darker lower down
	endif
	pop	xhl
	pop	xwa
	reti

; Writes the zero-ended text at XDE to the plane at XHL
Print:
	ld	a, (xde+)
	cp	a, 0
	ret	z
	sub	a, 32
	ld	w, 0
	ld	(xhl+), wa
	jr	Print

; The background's tiles by (row mod 4, column mod 2), and each band's palettes (bits 9-13 of a map entry, high
; byte) by (row / 4) mod 8
BandTiles:
	db	TILE_BG, TILE_BG, TILE_BG + 2, TILE_BG + 3, TILE_BG + 1, TILE_BG + 1, TILE_BG + 6, TILE_BG + 7
BandPalettes:
	db	0 << 1, 1 << 1, 2 << 1 | 20h, 3 << 1 | 20h, 3 << 1 | 20h, 2 << 1 | 20h, 1 << 1, 0 << 1

Title1:
	db	"RETROASSEMBLY", 0
	if	COLOR
Title2:
	db	"NEO GEO POCKET COLOR", 0
	else
Title2:
	db	"NEO GEO POCKET", 0
	endif
Title3:
	db	"STRESS TEST", 0

	if	COLOR
; Colour palettes (0BGR), soft: 16 for sprites (pastels), then 16 for plane 1 (the title in palette 0), then 16 for
; plane 2 (the bands' dusk blues, darker to lighter)
Palettes:
	dw	0, 9ADh, 0CDEh, 689h,  0, 0ACAh, 0CDCh, 787h,  0, 0DABh, 0EDDh, 978h,  0, 9CDh, 0CDEh, 689h
	dw	0, 0DB9h, 0EDCh, 987h,  0, 0AADh, 0DCEh, 879h,  0, 0BC9h, 0DECh, 897h,  0, 0ACDh, 0DEEh, 899h
	dw	0, 9ADh, 0CDEh, 689h,  0, 0ACAh, 0CDCh, 787h,  0, 0DABh, 0EDDh, 978h,  0, 9CDh, 0CDEh, 689h
	dw	0, 0DB9h, 0EDCh, 987h,  0, 0AADh, 0DCEh, 879h,  0, 0BC9h, 0DECh, 897h,  0, 0ACDh, 0DEEh, 899h
	dw	0, 432h, 0, 0DCCh
	rept	60
	dw	0
	endm
	dw	0, 854h, 865h, 644h,  0, 976h, 986h, 644h,  0, 0A87h, 0A98h, 644h,  0, 0A98h, 0BA9h, 644h
	rept	48
	dw	0
	endm
PalettesEnd:
Rainbow:
	include	"build/rainbow.inc"
	else
; Black and white palettes, shades 0 (white) to 7 (black) for colours 1-3: sprites, plane 1, plane 2
MonoPalettes:
	db	0, 2, 0, 4,  0, 3, 1, 5
	db	0, 5, 4, 1,  0, 5, 4, 1
	db	0, 1, 2, 3,  0, 2, 3, 4
	endif

Sine:
	include	"build/sine.inc"

Font:
	include	"build/font.inc"
FontEnd:


; The Z80's sound driver (ngp-z80.asm, assembled first), copied to its RAM
Z80Driver:
	binclude	"build/z80.bin"
Z80DriverEnd:
