; RetroAssembly's Channel F stress test, assembled with asl for the F8 (3850).
;
; The Channel F has no sprites, no interrupts from its video and no frame to wait for: a program draws by writing
; pixels one at a time through the ports, as fast as the CPU goes. This one never stops:
; - redraws the middle of the screen, column by column, with diagonal stripes that move on every pass
; - changes the middle rows' palettes (the per-row colour columns) on every pass, in bands that move
; - plays the one sound channel's three tones as a tune, changing with the drawing
; - shows the title, drawn once, in a 3x5 font, in the rows above and below
; The program uses none of the BIOS's routines.
;
; Scratchpad: r0 colour (port 1's bits 6-7), r1 X, r2 Y, r3 sound (port 5's bits 6-7), r4-r8 working;
; 16 (ISAR 20o) the pass, 17 the note counter

	cpu	f3850

TOP		equ	18		; the striped rows
BOTTOM		equ	48
LEFT		equ	4		; the visible columns
RIGHT		equ	105
BACKGROUND	equ	0C0h		; colours, as port 1 takes them
BLUE		equ	80h
RED		equ	40h
GREEN		equ	00h

	org	800h
	db	55h, 0			; a cartridge

Start:
	di
	clr
	lr	3, a
	lisu	2
	lisl	0
	lr	s, a			; the pass
	lisl	1
	lr	s, a			; the note counter

	; Clear the screen, every row in the black and white palette
	li	BACKGROUND
	lr	0, a
	clr
	lr	2, a
.clearRow:
	clr
	lr	1, a
.clearColumn:
	pi	Plot
	lr	a, 1
	inc
	lr	1, a
	ci	128
	bnz	.clearColumn
	lr	a, 2
	inc
	lr	2, a
	ci	64
	bnz	.clearRow

	; The title, in white
	li	GREEN			; colour 3: white in the black and white palette
	lr	0, a
	dci	Title1
	li	28
	lr	5, a
	li	5
	lr	6, a
	pi	DrawText
	dci	Title2
	li	38
	lr	5, a
	li	11
	lr	6, a
	pi	DrawText
	dci	Title3
	li	34
	lr	5, a
	li	52
	lr	6, a
	pi	DrawText

; Each pass: the stripes column by column, then the rows' palettes
Pass:
	li	LEFT
	lr	1, a
.column:
	li	TOP
	lr	2, a
.pixel:
	; Colour (X + Y + pass) / 8 mod 4, as port 1's bits 6-7
	lisu	2
	lisl	0
	lr	a, s
	as	1
	as	2
	sr	1
	sr	1
	sr	1
	ni	3
	sl	4
	sl	1
	sl	1
	lr	0, a
	pi	Plot
	lr	a, 2
	inc
	lr	2, a
	ci	BOTTOM
	bnz	.pixel
	; The tune: a new tone every 16 columns
	lisu	2
	lisl	1
	lr	a, s
	inc
	lr	s, a
	sr	4
	ni	7
	lr	4, a
	dci	Tune
	lr	a, 4
	adc
	lm
	lr	3, a
	lr	a, 1
	inc
	lr	1, a
	ci	RIGHT
	bnz	.column

	; The middle rows' palettes: bands of four rows, moving with the pass
	li	TOP
	lr	2, a
.palette:
	lisu	2
	lisl	0
	lr	a, s
	as	2
	sr	1
	sr	1
	ni	3
	ci	0
	bnz	.colourful
	lis	1			; light blue, green and grey only
.colourful:
	; Column 126 holds the palette (raw value p is port value (3 - p) << 6); column 125 holds 0
	com
	inc
	ai	3			; 3 - p
	sl	4
	sl	1
	sl	1
	lr	0, a
	li	126
	lr	1, a
	pi	Plot
	li	BACKGROUND
	lr	0, a
	li	125
	lr	1, a
	pi	Plot
	lr	a, 2
	inc
	lr	2, a
	ci	BOTTOM
	bnz	.palette

	lisu	2
	lisl	0
	lr	a, s
	inc
	inc
	lr	s, a
	jmp	Pass

; Writes pixel (r1, r2) in colour r0, with the sound bits in r3; A is lost
Plot:
	lr	a, 0
	outs	1
	lr	a, 1
	com
	outs	4
	lr	a, 2
	com
	ni	3Fh
	as	3
	outs	5
	li	60h
	outs	0
	li	40h
	outs	0
	lis	3			; the video chip's time to write
.wait:
	ai	0FFh
	bnz	.wait
	pop

; Draws the zero-ended text at DC from (r5, r6) in colour r0, in the 3x5 font
DrawText:
	lr	k, p
.char:
	lm
	ci	0
	bz	.done
	ai	256 - 32
	lr	4, a
	xdc				; DC1: the text; DC0: the font
	dci	Font
	lr	a, 4			; the glyph at Font + code * 5
	adc
	adc
	adc
	adc
	adc
	lr	a, 6
	lr	2, a
	lis	5
	lr	8, a			; rows
.row:
	lm
	lr	7, a
	lr	a, 5
	lr	1, a
	lis	3
	lr	4, a			; columns
.bit:
	lr	a, 7
	ni	80h
	bz	.skip
	pi	Plot
.skip:
	lr	a, 7
	sl	1
	lr	7, a
	lr	a, 1
	inc
	lr	1, a
	ds	4
	bnz	.bit
	lr	a, 2
	inc
	lr	2, a
	ds	8
	bnz	.row
	xdc				; DC0: the text again
	lr	a, 5
	ai	4
	lr	5, a
	br	.char
.done:
	pk

Title1:
	db	"RETROASSEMBLY", 0
Title2:
	db	"CHANNEL F", 0
Title3:
	db	"STRESS TEST", 0

; The tune, as port 5's tone bits: 1 kHz, 500 Hz, 120 Hz and silence
Tune:
	db	40h, 80h, 40h, 0C0h, 80h, 40h, 80h, 00h

Font:
	include	"build/font.inc"
