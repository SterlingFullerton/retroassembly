; RetroAssembly's Channel F stress test, assembled with asl for the F8 (3850).
;
; The Channel F has no sprites, no interrupts from its video and no frame to wait for: a program draws by writing
; pixels one at a time through the ports, as fast as the CPU goes. This one never stops:
; - moves wide diagonal stripes, soft green on light green and grey, across the middle of the screen a pixel a step, drawing every pixel whose colour changes
;   (about a frame's work a step, so they glide)
; - rewrites the middle rows' palettes (the per-row colour columns) every step, in bands that move slowly
; - plays the one sound channel's three tones as a tune, changing with the steps
; - shows the title, drawn once, in a 3x5 font, in the rows above and below, green on light grey
; The program uses none of the BIOS's routines.
;
; Scratchpad: r0 colour (port 1's bits 6-7), r1 X, r2 Y, r3 sound (port 5's bits 6-7), r4-r8 working;
; 16 (ISAR 20o) the step

	cpu	f3850

TOP		equ	18		; the striped rows
BOTTOM		equ	48
LEFT		equ	4		; the visible columns
RIGHT		equ	106		; (the last visible column is 105)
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
	lr	s, a			; the step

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

	; Every row in the light grey palette (column 126's raw value 3); the middle rows change later
	li	GREEN			; raw value 3
	lr	0, a
	li	126
	lr	1, a
	clr
	lr	2, a
.greyRow:
	pi	Plot
	lr	a, 2
	inc
	lr	2, a
	ci	64
	bnz	.greyRow

	; The title, in green on light grey
	li	GREEN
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

; The stripes, drawn whole once
	li	LEFT
	lr	1, a
.column:
	li	TOP
	lr	2, a
.pixel:
	clr
	as	1
	as	2
	lr	4, a			; (PI uses A)
	pi	StripeColour
	pi	Plot
	lr	a, 2
	inc
	lr	2, a
	ci	BOTTOM
	bnz	.pixel
	lr	a, 1
	inc
	lr	1, a
	ci	RIGHT
	bnz	.column

; Each step moves the stripes one pixel: only the pixels whose colour changes are drawn, one in every 16 across each
; row, so a step takes about a frame and the stripes glide
Step:
	li	TOP
	lr	2, a
.row:
	; The row's first changing pixel: X = LEFT + (-(LEFT + Y + pass + 1) mod 16)
	lisu	2
	lisl	0
	lr	a, s
	as	2
	ai	LEFT + 1
	com
	inc
	ni	0Fh
	ai	LEFT
	lr	1, a
.edge:
	lr	a, s
	inc
	as	1
	as	2
	lr	4, a			; (PI uses A)
	pi	StripeColour
	pi	Plot
	lr	a, 1
	ai	16
	lr	1, a
	ci	RIGHT - 1		; on while X <= RIGHT - 1
	bc	.edge
	lr	a, 2
	inc
	lr	2, a
	ci	BOTTOM
	bnz	.row

	; The middle rows' palettes: bands of four rows that move down a row every 16 steps, so a row's background
	; changes about once a second
	li	TOP
	lr	2, a
.palette:
	lisu	2
	lisl	0
	lr	a, s
	sr	4
	as	2
	sr	1
	sr	1
	sr	1
	ni	1
	ai	2			; light green or light grey, bands of eight rows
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

	; The tune: a new tone every eight steps
	lisu	2
	lisl	0
	lr	a, s
	sr	1
	sr	1
	sr	1
	ni	7
	lr	4, a
	dci	Tune
	lr	a, 4
	adc
	lm
	lr	3, a

	lr	a, s
	inc
	lr	s, a
	jmp	Step

; r0 = the stripes' colour at r4 = X + Y + step: green or the background, alternating every 16
StripeColour:
	lr	a, 4
	sr	4
	ni	1
	com
	inc
	ni	BACKGROUND		; green (00h) or the background (C0h)
	lr	0, a
	pop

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
