; RetroAssembly's Odyssey² (Videopac) stress test, assembled with asl for the 8048.
;
; The 8244 video chip has a handful of objects and no line interrupt, so the CPU does what demanding games do,
; all frame long:
; - follows the beam line by line, setting the background and grid colours on every line (in bands of 8 lines that glide)
; - reuses the twelve single characters part-way down the screen, to show more than the chip holds at once
; - moves all four sprites and rewrites the grid every frame
; - plays the sound channel, notes and noise beats
; - shows the title with the chip's own characters: the four quads, then the singles twice
; It never waits idle: between lines and frames it polls the video chip and keeps a counter going. Interrupts stay
; off and the program uses none of the BIOS's routines; the BIOS only starts it, at 400h.

	cpu	8048

VDC_CONTROL	equ	0A0h
VDC_STATUS	equ	0A1h
VDC_COLOUR	equ	0A3h
VDC_LINE	equ	0A4h
VDC_SOUND	equ	0A7h		; A7-A9 the shift register, AA its control
CONTROL_OFF	equ	0Ah		; grid and beam position on, objects off (for writing them)
CONTROL_ON	equ	2Ah		; grid, objects and beam position on
REUSE_LINE	equ	52		; the singles move to the bottom row from here
P1_VDC		equ	34h		; port 1: the video chip selected, external RAM off, bright colours

; Internal RAM: bank 0's R4 is the frame, R5 the last line seen, R6 whether the singles have moved, R3 the colours'
; offset
WORK		equ	32		; a counter the CPU keeps going while it waits

	org	400h
	jmp	Start			; reset, after the BIOS's own start-up
	jmp	Interrupt		; the video chip's interrupt (left off)
	jmp	Interrupt		; the timer (left off)
	jmp	Interrupt
	jmp	Start
	jmp	Interrupt

Interrupt:
	retr

Start:
	dis	i
	dis	tcnti
	stop	tcnt
	sel	rb0
	mov	a, #P1_VDC
	outl	p1, a
	mov	r0, #VDC_CONTROL
	mov	a, #CONTROL_OFF
	movx	@r0, a

	; Clear the objects (00h-9Fh) and the grid (C0h-EFh)
	mov	r0, #0
.clearObjects:
	clr	a
	movx	@r0, a
	inc	r0
	mov	a, r0
	xrl	a, #0A0h
	jnz	.clearObjects
	mov	r0, #0C0h
.clearGrid:
	clr	a
	movx	@r0, a
	inc	r0
	mov	a, r0
	xrl	a, #0F0h
	jnz	.clearGrid

	; The title's quads (static) and the four sprites' shapes and colours
	mov	r0, #40h
	mov	r1, #TitleQuads & 0FFh
	mov	r2, #64
	call	CopyTable
	mov	r3, #4
	mov	r0, #80h
.shapes:
	mov	r1, #Ball & 0FFh
	mov	r2, #8
	call	CopyTable
	djnz	r3, .shapes
	mov	r0, #02h
	mov	a, #0Ch			; colour 1, double size
.attributes:
	movx	@r0, a
	add	a, #08h			; the next colour
	xch	a, r0
	add	a, #4
	xch	a, r0
	mov	r7, a
	mov	a, r0
	xrl	a, #12h
	jz	.ready
	mov	a, r7
	jmp	.attributes
.ready:
	mov	r3, #0
	mov	r4, #0
	mov	r5, #0
	mov	r6, #0

; The frame: wait for the vertical blank, keeping busy
WaitBlank:
	mov	r1, #WORK
	inc	@r1
	mov	r0, #VDC_STATUS
	movx	a, @r0
	jb3	Blank
	jmp	Display

; The vertical blank: objects off, then the frame's writes, then objects on
Blank:
	mov	r0, #VDC_CONTROL
	mov	a, #CONTROL_OFF
	movx	@r0, a
	inc	r4
	; The singles back to the top row
	mov	r0, #10h
	mov	r1, #TitleRowA & 0FFh
	mov	r2, #48
	call	CopyTable
	call	MoveSprites
	call	MoveGrid
	call	Sound
	mov	r0, #VDC_CONTROL
	mov	a, #CONTROL_ON
	movx	@r0, a
	mov	r6, #0
	mov	a, r4			; R3: the colours' offset, a line every four frames, so the bands glide
	anl	a, #03h
	jnz	.end
	inc	r3
	; Wait for the blank to end
.end:
	mov	r1, #WORK
	inc	@r1
	mov	r0, #VDC_STATUS
	movx	a, @r0
	jb3	.end
	; fall through

; The picture: on every new line, the background and grid colours from a rainbow, in bands of 8 lines that move
Display:
	mov	r0, #VDC_STATUS
	movx	a, @r0
	jb3	Blank
	mov	r0, #VDC_LINE
	movx	a, @r0
	xch	a, r5
	xrl	a, r5
	jz	Display			; the same line
	; Once, part-way down: the singles to the bottom row
	mov	a, r6
	jnz	.colour
	mov	a, r5
	add	a, #256 - REUSE_LINE
	jnc	.colour
	mov	r6, #1
	mov	r0, #VDC_CONTROL
	mov	a, #CONTROL_OFF
	movx	@r0, a
	mov	r0, #10h
	mov	r1, #TitleRowB & 0FFh
	mov	r2, #48
	call	CopyTable
	mov	r0, #VDC_CONTROL
	mov	a, #CONTROL_ON
	movx	@r0, a
.colour:
	mov	a, r5
	add	a, r3
	rr	a
	rr	a
	rr	a
	anl	a, #0Fh
	add	a, #Colours & 0FFh
	call	Lookup
	mov	r0, #VDC_COLOUR
	movx	@r0, a
	jmp	Display

	org	500h			; (conditional jumps stay within a 256-byte page)
; The sprites: each crossing the screen at its own height and speed, (sprite + 1) / 4 pixels a frame
MoveSprites:
	mov	r0, #00h
	mov	r2, #0			; sprite
.sprite:
	mov	a, r2
	swap	a
	add	a, r2
	add	a, r2
	add	a, r2
	add	a, r2
	add	a, #70			; Y = 70 + sprite * 20
	movx	@r0, a			; Y
	inc	r0
	mov	a, r2
	inc	a
	mov	r7, a
	clr	a
.speed:
	add	a, r3
	djnz	r7, .speed		; (frame / 4) * (sprite + 1)
	anl	a, #7Fh
	add	a, #16
	movx	@r0, a			; X
	inc	r0
	inc	r0
	inc	r0
	inc	r2
	mov	a, r2
	xrl	a, #4
	jnz	.sprite
	ret

; The grid: rewritten every frame, its segments changing every 64 frames
MoveGrid:
	mov	a, r4
	swap	a
	rr	a
	rr	a
	anl	a, #03h
	add	a, #GridPatterns & 0FFh
	call	Lookup
	mov	r7, a
	mov	r0, #0C0h
	mov	r2, #9
.horizontal:
	mov	a, r7
	movx	@r0, a
	rl	a
	mov	r7, a
	inc	r0
	djnz	r2, .horizontal
	mov	r0, #0E0h
	mov	r2, #10
.vertical:
	mov	a, r7
	cpl	a
	movx	@r0, a
	rr	a
	cpl	a
	mov	r7, a
	inc	r0
	djnz	r2, .vertical
	ret

	org	600h
; The sound: a note every eight frames, fading, with a noise beat every fourth frame
Sound:
	mov	a, r4
	anl	a, #07h
	jnz	.control
	; A new note: its 24-bit pattern
	mov	a, r4
	rr	a
	rr	a
	rr	a
	anl	a, #07h
	mov	r7, a
	add	a, r7
	add	a, r7			; note * 3
	add	a, #Notes & 0FFh
	mov	r1, a
	mov	r0, #VDC_SOUND
	mov	r2, #3
	call	CopyTable
.control:
	mov	a, r4
	anl	a, #03h
	jnz	.tone
	mov	a, #0CAh		; on, noise, volume 10
	jmp	.write
.tone:
	mov	a, r4
	anl	a, #07h
	cpl	a
	anl	a, #07h
	add	a, #88h			; on, volume 8 + 7..0
.write:
	mov	r0, #0AAh
	movx	@r0, a
	ret

	org	700h
; Copies R2 bytes from this page's table at R1 to the video chip from R0
CopyTable:
	mov	a, r1
	movp	a, @a
	movx	@r0, a
	inc	r0
	inc	r1
	djnz	r2, CopyTable
	ret

; A = this page's table at A
Lookup:
	movp	a, @a
	ret

; Background (bits 3-5) and grid (bits 0-2) colours, the grid matching the background so it stays out of sight:
; soft wide bands of grey and light blue. Bit 6 (the grid's brightness, already bright here) alternates, so the
; register still changes every 8 lines, as much work for the video chip's emulation as before, with nothing shown
Colours:
	db	00h, 40h, 00h, 40h, 00h, 40h, 00h, 40h
	db	09h, 49h, 09h, 49h, 09h, 49h, 09h, 49h

GridPatterns:
	db	11h, 22h, 44h, 88h, 33h, 66h, 0CCh, 99h

; The ball, a row a byte, the left pixel in bit 0
Ball:
	db	3Ch, 7Eh, 0FFh, 0FFh, 0FFh, 0FFh, 7Eh, 3Ch

; Notes as 24-bit patterns: square waves of 24, 12, 8, 6, 4 and 3 bits, and two in between
Notes:
	db	0FFh, 0F0h, 00h
	db	0FCh, 0FCh, 0Ch
	db	0F0h, 0F0h, 0F0h
	db	0E3h, 8Eh, 38h
	db	0CCh, 0CCh, 0CCh
	db	92h, 49h, 24h
	db	0F8h, 3Eh, 0Fh
	db	0C6h, 31h, 8Ch

	include	"build/text.inc"
