; RetroAssembly's ColecoVision stress test, assembled with asl for the Z80.
;
; The TMS9918A has no scroll registers or line interrupts, so it works the way demanding games do:
; - Graphics II, with the whole pattern area's names rewritten every frame, scrolling the background slowly
; - all 32 sprites, 8x8 magnified, in rows of four, the most the VDP shows on a line
; - the backdrop colour register rewritten eight times down the screen at timed points after the frame interrupt
;   (always the same, so nothing flashes)
; - all four sound channels of the SN76489 (three tones and noise) playing
; - the title on the bottom three rows, over soft green bands and hills
; Between frames the Z80 keeps working (a random-number loop writing to RAM), so it never sits idle.
; The cartridge header skips the BIOS's title screen; the program uses none of the BIOS's routines.

	cpu	z80

VDP_DATA	equ	0BEh
VDP_CONTROL	equ	0BFh
PSG		equ	0FFh

; VRAM (Graphics II)
PATTERNS	equ	0000h		; three 2 KB thirds
SPRITE_PATTERNS	equ	1800h
COLORS		equ	2000h		; three 2 KB thirds
NAMES		equ	3800h
SPRITES		equ	3B00h

; RAM (1 KB from 7000h)
FRAME		equ	7000h
DONE		equ	7001h
SCROLL		equ	7002h		; the scroll the rows were last worked out for
SPRITE_TABLE	equ	7010h		; 128 bytes, copied to the VDP every frame
WORK		equ	7100h		; the random-number loop's output, 256 bytes
ROWS		equ	7200h		; the four kinds of background row, 128 bytes
STACK_TOP	equ	7400h

TILE_BG		equ	64
TITLE_ROW	equ	21

	org	8000h
	db	55h, 0AAh		; skip the BIOS's title screen
	dw	0			; sprite name table, for the BIOS
	dw	0			; sprite order table, for the BIOS
	dw	7020h			; work buffer, for the BIOS
	dw	0			; controller map, for the BIOS
	dw	Start
	jp	Ignore			; RST 08h
	jp	Ignore			; RST 10h
	jp	Ignore			; RST 18h
	jp	Ignore			; RST 20h
	jp	Ignore			; RST 28h
	jp	Ignore			; RST 30h
	jp	Ignore			; RST 38h, the maskable interrupt
	jp	Nmi			; the VDP's frame interrupt

Start:
	di
	ld	sp, STACK_TOP
	; Sound off while setting up
	ld	a, 9Fh
	out	(PSG), a
	ld	a, 0BFh
	out	(PSG), a
	ld	a, 0DFh
	out	(PSG), a
	ld	a, 0FFh
	out	(PSG), a

	; VDP registers: display off for now
	ld	hl, VdpRegisters
	ld	b, 8
	ld	c, 80h
.register:
	ld	a, (hl)
	out	(VDP_CONTROL), a
	ld	a, c
	out	(VDP_CONTROL), a
	inc	hl
	inc	c
	djnz	.register

	; Patterns and colours for each third
	ld	de, PATTERNS
	call	.third
	ld	de, PATTERNS + 800h
	call	.third
	ld	de, PATTERNS + 1000h
	call	.third
	; The sprite's pattern
	ld	de, SPRITE_PATTERNS
	call	SetWriteAddress
	ld	hl, Ball
	ld	bc, 8
	call	WriteVram
	; Names: blank, then the title
	ld	de, NAMES
	call	SetWriteAddress
	ld	bc, 768
.blank:
	xor	a
	out	(VDP_DATA), a
	dec	bc
	ld	a, b
	or	c
	jr	nz, .blank
	ld	de, NAMES + TITLE_ROW * 32 + 9
	ld	hl, Title1
	call	Print
	ld	de, NAMES + (TITLE_ROW + 1) * 32 + 10
	ld	hl, Title2
	call	Print
	ld	de, NAMES + (TITLE_ROW + 2) * 32 + 10
	ld	hl, Title3
	call	Print
	jr	.ready

; One third: the font and background patterns at DE, and their colours 2000h above
.third:
	push	de
	call	SetWriteAddress
	ld	hl, Font
	ld	bc, FontEnd - Font
	call	WriteVram
	pop	de
	ld	hl, COLORS
	add	hl, de
	ex	de, hl
	call	SetWriteAddress
	ld	bc, 64 * 8		; the font: grey on dark blue
.fontColour:
	ld	a, 0E4h
	out	(VDP_DATA), a
	dec	bc
	ld	a, b
	or	c
	jr	nz, .fontColour
	ld	hl, PatternColours
	ld	bc, 8 * 8
	jp	WriteVram

.ready:
	; Sprites, the sound's fixed settings, then the display and frame interrupt on
	xor	a
	ld	(FRAME), a
	ld	(DONE), a
	dec	a
	ld	(SCROLL), a
	call	MoveSprites
	ld	a, 0E1h			; 16 KB, display on, frame interrupt, 8x8 magnified sprites
	out	(VDP_CONTROL), a
	ld	a, 81h
	out	(VDP_CONTROL), a
	in	a, (VDP_CONTROL)
	ld	hl, WORK
	ld	bc, 0ACE1h

; Work until the frame interrupt: a random-number generator writing to RAM
Main:
	ld	a, b
	rra
	ld	a, c
	rra
	xor	b
	ld	b, a
	ld	a, c
	rla
	xor	b
	ld	c, a
	ld	(hl), a
	inc	l
	ld	a, (DONE)
	or	a
	jr	z, Main
	xor	a
	ld	(DONE), a
	push	bc
	push	hl
	call	CopySprites
	call	ScrollNames
	call	Sound
	call	MoveSprites
	call	Bands
	pop	hl
	pop	bc
	jr	Main

; Copies the sprite table to the VDP
CopySprites:
	ld	de, SPRITES
	call	SetWriteAddress
	ld	hl, SPRITE_TABLE
	ld	bc, 128
	jp	WriteVram

; Rewrites the 21 rows of background names every frame, scrolled a tile further every 32 frames (slow, so nothing
; flashes). A row's names depend only on (row / 2) mod 4, so the four kinds of row are worked out when the scroll
; changes, then written out a byte every 32 cycles (Graphics II's limit while the screen is drawn); a frame's work
; has to fit in the frame, or the backdrop bands would land in different places on alternate frames
ScrollNames:
	ld	a, (FRAME)
	rlca
	rlca
	rlca
	and	07h			; frame / 32 mod 8 (the pattern repeats every 8 tiles)
	ld	e, a			; E: the scroll
	ld	hl, SCROLL
	cp	(hl)
	jr	z, .write		; the rows only change with the scroll
	ld	(hl), a
	ld	hl, ROWS
	ld	d, 0			; D: the kind of row
.kind:
	ld	c, 0			; C: column
.cell:
	ld	a, c
	add	a, e
	and	1
	ld	b, a
	ld	a, d
	add	a, a
	add	a, b			; kind * 2 + (column + scroll) mod 2
	push	hl
	ld	hl, BandTiles
	add	a, l
	ld	l, a
	jr	nc, .tile
	inc	h
.tile:
	ld	a, (hl)
	pop	hl
	ld	(hl), a
	inc	hl
	inc	c
	bit	5, c
	jr	z, .cell
	inc	d
	bit	2, d
	jr	z, .kind
.write:
	ld	de, NAMES
	call	SetWriteAddress
	ld	d, 0			; D: row
.row:
	ld	a, d
	and	3
	rrca
	rrca
	rrca				; kind * 32
	ld	l, a
	ld	h, ROWS >> 8
	ld	bc, 32 * 256 + VDP_DATA
.out:
	outi
	nop
	jr	nz, .out
	inc	d
	ld	a, d
	cp	TITLE_ROW
	jr	nz, .row
	ret

; Places the 32 sprites for the next frame in the RAM copy: eight rows of four, bobbing and swaying slowly
MoveSprites:
	ld	ix, SPRITE_TABLE
	ld	d, 0			; row
.row:
	ld	a, (FRAME)
	ld	e, a
	ld	a, d
	rrca
	rrca
	rrca
	add	a, e			; frame + row * 32
	call	SineA
	rrca
	rrca
	rrca
	rrca
	and	0Fh
	ld	e, a
	ld	a, d
	add	a, a
	add	a, a
	add	a, a
	add	a, d
	add	a, d
	add	a, a
	sub	d			; row * 19
	add	a, e
	ld	e, a			; the row's Y
	ld	c, 0			; column
.column:
	ld	(ix + 0), e
	ld	a, (FRAME)
	add	a, c
	add	a, d
	call	SineA
	rrca
	rrca
	rrca
	rrca
	and	0Fh
	ld	b, a			; a slow sway, 0..15
	ld	a, c
	rrca
	rrca				; column * 64
	add	a, b
	ld	(ix + 1), a
	ld	(ix + 2), 0
	ld	a, c
	add	a, d
	and	2
	add	a, 5
	ld	(ix + 3), a		; light blue or cyan
	inc	ix
	inc	ix
	inc	ix
	inc	ix
	inc	c
	ld	a, c
	cp	4
	jr	nz, .column
	inc	d
	ld	a, d
	cp	8
	jr	nz, .row
	ret

; A = the sine table at A
SineA:
	push	hl
	ld	h, Sine >> 8
	ld	l, a
	ld	a, (hl)
	pop	hl
	ret

; Changes the backdrop colour eight times, every seven lines or so, starting after this frame's work; the colours
; move down a band every 32 frames
Bands:
	ld	a, (FRAME)
	rlca
	rlca
	rlca
	ld	d, a
	ld	b, 8
.band:
	ld	a, d
	and	7
	ld	e, a
	ld	a, b
	add	a, e
	and	7
	ld	hl, BandColours
	add	a, l
	ld	l, a
	jr	nc, .colour
	inc	h
.colour:
	ld	a, (hl)
	out	(VDP_CONTROL), a
	ld	a, 87h
	out	(VDP_CONTROL), a
	; About seven lines (7 x 228 cycles)
	ld	c, 100
.wait:
	dec	c
	jr	nz, .wait
	djnz	.band
	ret

; A note on every channel, each at its own pace
Sound:
	ld	a, (FRAME)
	ld	c, a
	; Tone 0: a melody, a note every eight frames, fading
	rrca
	rrca
	rrca
	and	7
	ld	d, 80h
	call	Tone
	ld	a, c
	and	7
	or	90h
	out	(PSG), a
	; Tone 1: a harmony
	ld	a, c
	rrca
	rrca
	rrca
	add	a, 2
	and	7
	ld	d, 0A0h
	call	Tone
	ld	a, c
	and	7
	add	a, 3
	or	0B0h
	out	(PSG), a
	; Tone 2: the bass, a new note every 32 frames
	ld	a, c
	rlca
	rlca
	rlca
	and	1
	or	8
	ld	d, 0C0h
	call	Tone
	ld	a, 0D3h
	out	(PSG), a
	; Noise, a beat every four frames
	ld	a, c
	and	3
	jr	nz, .noiseVolume
	ld	a, 0E5h
	out	(PSG), a
.noiseVolume:
	ld	a, c
	and	3
	add	a, a
	add	a, a
	or	0F0h
	out	(PSG), a
	ret

; Writes note A's period (A indexes Periods) to the tone channel whose latch bits are in D
Tone:
	add	a, a
	ld	l, a
	ld	h, 0
	push	de
	ld	de, Periods
	add	hl, de
	pop	de
	ld	a, (hl)
	and	0Fh
	or	d
	out	(PSG), a
	ld	a, (hl)
	inc	hl
	ld	e, (hl)
	rrca
	rrca
	rrca
	rrca
	and	0Fh
	ld	d, a
	ld	a, e
	rlca
	rlca
	rlca
	rlca
	and	30h
	or	d
	out	(PSG), a
	ret

; The frame interrupt: acknowledged, and the frame counted
Nmi:
	push	af
	in	a, (VDP_CONTROL)
	ld	a, (FRAME)
	inc	a
	ld	(FRAME), a
	ld	a, 1
	ld	(DONE), a
	pop	af
	retn

Ignore:
	ei
	reti

; Sets the VDP to write from VRAM address DE
SetWriteAddress:
	ld	a, e
	out	(VDP_CONTROL), a
	ld	a, d
	or	40h
	out	(VDP_CONTROL), a
	ret

; Writes BC bytes from HL to VRAM
WriteVram:
	ld	a, (hl)
	out	(VDP_DATA), a
	inc	hl
	dec	bc
	ld	a, b
	or	c
	jr	nz, WriteVram
	ret

; Writes the zero-ended text at HL to the names from DE
Print:
	call	SetWriteAddress
.char:
	ld	a, (hl)
	or	a
	ret	z
	sub	32
	out	(VDP_DATA), a
	inc	hl
	jr	.char

; Graphics II, 16 KB, display off for now, 8x8 magnified sprites; the tables above; black backdrop
VdpRegisters:
	db	02h, 81h, NAMES >> 10, 0FFh, 03h, SPRITES >> 7, SPRITE_PATTERNS >> 11, 01h

Title1:
	db	"RETROASSEMBLY", 0
Title2:
	db	"COLECOVISION", 0
Title3:
	db	"STRESS TEST", 0

; The background tiles' colours (foreground, background) by row: soft greens
PatternColours:
	rept	8 * 8
	db	2Ch			; medium green on dark green, close in brightness
	endm

; The background's tiles by (row mod 4, column mod 2)
BandTiles:
	db	TILE_BG, TILE_BG, TILE_BG + 2, TILE_BG + 3, TILE_BG + 1, TILE_BG + 1, TILE_BG + 6, TILE_BG + 7

; The backdrop colours the bands write: all dark green, as the border. The TMS9918A gives no way to find a line, so the bands' places
; depend on timing and can shift between frames; with one colour the writes still cost their time and nothing on
; screen flashes
BandColours:
	db	0Ch, 0Ch, 0Ch, 0Ch, 0Ch, 0Ch, 0Ch, 0Ch

; Tone periods (3579545 / 32 / Hz): C5 D5 E5 F5 G5 A5 B5 C6, then the bass's C3 and A2
Periods:
	dw	214, 191, 170, 160, 143, 127, 113, 107
	dw	855, 1017

Ball:
	db	3Ch, 7Eh, 0FFh, 0FFh, 0FFh, 0FFh, 7Eh, 3Ch

Font:
	include	"build/font.inc"
FontEnd:

	align	256
Sine:
	include	"build/sine.inc"
