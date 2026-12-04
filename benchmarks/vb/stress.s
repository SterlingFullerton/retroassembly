/*
 * RetroAssembly's Virtual Boy stress test, assembled with GNU as for the V810 (binutils with the v810-gcc patches).
 *
 * Every frame, never halting, the VIP draws four worlds, back to front:
 * - an affine background over the whole screen, soft bands and hills turning slowly: the CPU works out every line's
 *   parameters each frame
 * - an H-bias background over the top half (strips of hills), every line shifted by its own amount, worked out
 *   each frame
 * - 1,023 objects, the most the VIP shows: a grid of balls four deep, moving
 * - the title, on one line at the bottom
 * The hardware timer interrupts about once per 8-line block the VIP draws and rewrites the H-bias layer's palette
 * register part-way through the frame (with the same value: nothing on screen flashes). Everything moves smoothly and
 * slowly; nothing alternates between frames. All six sound channels play: five waves (the fifth sweeping) and noise.
 * Between frames the CPU keeps working (a random-number loop writing to RAM), so it never sits idle; it waits for the
 * frame through a flag the VIP's drawing-finished interrupt sets, never by polling the VIP.
 */

	.set	VIP, 0x0005F800		/* VIP registers */
	.set	INTPND, 0x00
	.set	INTENB, 0x02
	.set	INTCLR, 0x04
	.set	DPCTRL, 0x22
	.set	BRTA, 0x24
	.set	BRTB, 0x26
	.set	BRTC, 0x28
	.set	REST, 0x2A
	.set	FRMCYC, 0x2E
	.set	XPCTRL, 0x42
	.set	SPT0, 0x48
	.set	GPLT0, 0x60
	.set	JPLT0, 0x68
	.set	BKCOL, 0x70
	.set	XPEND, 0x4000

	.set	CHARS, 0x00078000	/* characters 0-2047, 16 bytes each */
	.set	BGMAP, 0x00020000	/* background map segments, 8 KB each */
	.set	AFFINE_PARAMS, BGMAP + 10 * 0x2000
	.set	HBIAS_PARAMS, BGMAP + 12 * 0x2000
	.set	WORLDS, 0x0003D800
	.set	COLUMNS, 0x0003DC00
	.set	OAM, 0x0003E000

	.set	VSU, 0x01000000
	.set	SSTOP, 0x01000580
	.set	CHANNEL, 0x01000400	/* channel n's registers at CHANNEL + n * 0x40 */
	.set	SxINT, 0x00
	.set	SxLRV, 0x04
	.set	SxFQL, 0x08
	.set	SxFQH, 0x0C
	.set	SxEV0, 0x10
	.set	SxEV1, 0x14
	.set	SxRAM, 0x18
	.set	S5SWP, 0x1C

	.set	TLR, 0x02000018		/* the timer */
	.set	THR, 0x0200001C
	.set	TCR, 0x02000020
	.set	WCR, 0x02000024

	.set	WRAM, 0x05000000
	.set	FRAME, 0x00		/* variables, from WRAM */
	.set	DONE, 0x04
	.set	TICK, 0x08
	.set	WORK, 0x1000		/* the random-number loop's output, 4 KB */
	.set	STACK, 0x0500FFF0

	.set	TILE_BG, 64
	.set	TILE_BALL, 68
	.set	TILE_BLANK, 69

/* Loads a 32-bit value */
	.macro	li value, reg
	movhi	hi(\value), r0, \reg
	movea	lo(\value), \reg, \reg
	.endm

/* Interpolated sine: \out = (the sine table between steps r23 + \offset and the next, r24 eighths along) - 128,
   times 4, in 7.9 fixed (uses r10, r15, r16) */
	.macro	isine offset, out
	addi	\offset, r23, r10
	andi	0xFF, r10, r10
	add	r19, r10
	ld.b	0[r10], r15
	andi	0xFF, r15, r15
	addi	\offset + 1, r23, r10
	andi	0xFF, r10, r10
	add	r19, r10
	ld.b	0[r10], r16
	andi	0xFF, r16, r16
	sub	r15, r16
	mul	r24, r16
	sar	3, r16
	add	r16, r15
	addi	-128, r15, \out
	shl	2, \out
	.endm

/* Fills \count halfwords from \address with \value (uses r10-r12) */
	.macro	fillh address, count, value
	li	\address, r10
	li	\count, r11
	li	\value, r12
	jal	FillHalfwords
	.endm

	.section .text
	.global	_start
_start:
	li	STACK, sp
	li	VIP, r20
	li	WRAM, r21
	mov	r0, r1
	li	WCR, r10
	st.b	r0, 0[r10]

	/* The VIP: interrupts off, display and drawing on, every frame drawn */
	st.h	r0, INTENB[r20]
	li	0xE01F, r10
	st.h	r10, INTCLR[r20]
	li	0x0302, r10		/* SYNCE, RE, DISP */
	st.h	r10, DPCTRL[r20]
	li	20, r10		/* calm brightness: shades 20, 40 and 70 */
	st.h	r10, BRTA[r20]
	li	20, r10
	st.h	r10, BRTB[r20]
	li	30, r10
	st.h	r10, BRTC[r20]
	st.h	r0, REST[r20]
	st.h	r0, FRMCYC[r20]
	st.h	r0, BKCOL[r20]
	/* Palettes, neighbouring shades only: the affine bands 1 and 2, the H-bias hills 2 and 1, the title on black,
	   the balls 3 with a 2 edge */
	li	0xA4, r10
	st.h	r10, GPLT0 + 0[r20]
	li	0x98, r10
	st.h	r10, GPLT0 + 2[r20]
	li	0x98, r10
	st.h	r10, GPLT0 + 4[r20]
	li	0xC0, r10
	st.h	r10, GPLT0 + 6[r20]
	li	0xBC, r10
	st.h	r10, JPLT0 + 0[r20]
	st.h	r10, JPLT0 + 2[r20]
	st.h	r10, JPLT0 + 4[r20]
	st.h	r10, JPLT0 + 6[r20]
	/* One object group: objects 1023 down to 1 */
	st.h	r0, SPT0 + 0[r20]
	st.h	r0, SPT0 + 2[r20]
	st.h	r0, SPT0 + 4[r20]
	li	1023, r10
	st.h	r10, SPT0 + 6[r20]

	/* Characters, the column table */
	li	Font, r10
	li	CHARS, r11
	movea	(FontEnd - Font) / 2, r0, r12	/* (li's hi() mishandles a label difference) */
	jal	CopyHalfwords
	li	ColumnTable, r10
	li	COLUMNS, r11
	li	256, r12
	jal	CopyHalfwords
	li	ColumnTable, r10
	li	COLUMNS + 0x200, r11
	li	256, r12
	jal	CopyHalfwords

	/* Clear the worlds, the objects and the map segments we use */
	fillh	WORLDS, 32 * 16, 0
	fillh	OAM, 1024 * 4, 0
	fillh	BGMAP + 1 * 0x2000, 64 * 64, TILE_BLANK
	fillh	BGMAP + 2 * 0x2000, 64 * 64, TILE_BLANK
	fillh	AFFINE_PARAMS, 224 * 8, 0
	fillh	HBIAS_PARAMS, 224 * 2, 0

	/* Segment 0: the affine background, soft bands joined by gentle hills */
	li	BGMAP, r10
	mov	r0, r11			/* row */
1:	mov	r0, r12			/* column */
2:	andi	3, r11, r13
	shl	1, r13
	andi	1, r12, r14
	add	r14, r13		/* (row mod 4) * 2 + column mod 2 */
	li	BandTiles, r14
	add	r14, r13
	ld.b	0[r13], r14
	andi	0xFF, r14, r14
	st.h	r14, 0[r10]
	add	2, r10
	add	1, r12
	li	64, r15
	cmp	r15, r12
	bne	2b
	add	1, r11
	cmp	r15, r11
	bne	1b

	/* Segment 1: the H-bias layer, a strip of hills every fourth row in palette 1, the rest transparent */
	li	BGMAP + 0x2000, r10
	mov	r0, r11
1:	mov	r0, r12
2:	andi	3, r11, r13
	cmp	1, r13
	bne	3f
	andi	1, r12, r13
	addi	(1 << 14) | (TILE_BG + 2), r13, r13
	st.h	r13, 0[r10]
3:	add	2, r10
	add	1, r12
	li	64, r15
	cmp	r15, r12
	bne	2b
	add	1, r11
	cmp	r15, r11
	bne	1b

	/* Segment 2: the title, a solid row */
	fillh	BGMAP + 2 * 0x2000, 48, 3 << 14
	li	Title, r10
	li	BGMAP + 2 * 0x2000 + 5 * 2, r11
	li	3 << 14, r12
1:	ld.b	0[r10], r13
	andi	0xFF, r13, r13
	cmp	r0, r13
	be	2f
	add	-16, r13
	add	-16, r13
	or	r12, r13
	st.h	r13, 0[r11]
	add	1, r10
	add	2, r11
	br	1b
2:

	/* Objects 1-1023: the ball, both eyes, palettes 0-3; placed every frame */
	li	OAM + 8, r10
	li	1, r11
1:	li	0xC000, r12
	st.h	r12, 2[r10]
	mov	r11, r12
	andi	3, r12, r12
	shl	14, r12
	ori	TILE_BALL, r12, r12
	st.h	r12, 6[r10]
	add	8, r10
	add	1, r11
	li	1024, r12
	cmp	r12, r11
	bne	1b

	/* The worlds, from 31 down */
	li	WORLDS + 31 * 32, r10
	li	0xE000, r11		/* both eyes, affine, segment 0 */
	st.h	r11, 0[r10]
	li	383, r11
	st.h	r11, 14[r10]
	li	223, r11
	st.h	r11, 16[r10]
	li	(AFFINE_PARAMS - BGMAP) / 2, r11
	st.h	r11, 18[r10]
	li	WORLDS + 30 * 32, r10
	li	0xD001, r11		/* both eyes, H-bias, segment 1 */
	st.h	r11, 0[r10]
	li	383, r11
	st.h	r11, 14[r10]
	li	111, r11
	st.h	r11, 16[r10]
	li	(HBIAS_PARAMS - BGMAP) / 2, r11
	st.h	r11, 18[r10]
	li	WORLDS + 29 * 32, r10
	li	0xF000, r11		/* both eyes, objects */
	st.h	r11, 0[r10]
	li	WORLDS + 28 * 32, r10
	li	0xC002, r11		/* both eyes, normal, segment 2 */
	st.h	r11, 0[r10]
	li	208, r11
	st.h	r11, 6[r10]		/* GY */
	li	383, r11
	st.h	r11, 14[r10]
	li	7, r11
	st.h	r11, 16[r10]
	li	WORLDS + 27 * 32, r10
	li	0x0040, r11		/* the end */
	st.h	r11, 0[r10]

	/* Sound: the waveforms (only while every channel is stopped), then the channels' settings */
	li	SSTOP, r10
	li	1, r11
	st.b	r11, 0[r10]
	li	Waves, r10
	li	VSU, r11
	li	5 * 32, r12
1:	ld.b	0[r10], r13
	st.b	r13, 0[r11]
	add	1, r10
	add	4, r11
	add	-1, r12
	bne	1b
	li	CHANNEL, r22
	mov	r0, r10			/* channel n uses waveform n */
	mov	r22, r11
1:	st.b	r10, SxRAM[r11]
	addi	0x40, r11, r11
	add	1, r10
	cmp	5, r10
	bne	1b
	li	0x99, r10
	st.b	r10, 0x80 + SxLRV[r22]	/* channel 3, the bass */
	li	0xA0, r10
	st.b	r10, 0x80 + SxEV0[r22]
	li	0x66, r10
	st.b	r10, 0xC0 + SxLRV[r22]	/* channel 4, a held pad */
	li	0x80, r10
	st.b	r10, 0xC0 + SxEV0[r22]
	li	0xCC, r10
	st.b	r10, 0x100 + SxLRV[r22]	/* channel 5, sweeping */
	li	0xC0, r10
	st.b	r10, 0x100 + SxEV0[r22]
	li	0x40, r10
	st.b	r10, 0x100 + SxEV1[r22]
	li	0x4A, r10
	st.b	r10, 0x100 + S5SWP[r22]

	/* Interrupts: the VIP's drawing-finished, and the timer every 60 microseconds */
	st.w	r0, FRAME[r21]
	st.w	r0, DONE[r21]
	st.w	r0, TICK[r21]
	li	XPEND, r10
	st.h	r10, INTENB[r20]
	li	0x0002, r10		/* drawing on */
	st.h	r10, XPCTRL[r20]
	li	TLR, r10
	li	2, r11			/* counts 2, 1, 0: three 20-microsecond ticks */
	st.b	r11, 0[r10]
	li	THR, r10
	st.b	r0, 0[r10]
	li	TCR, r10
	li	0x1D, r11		/* 20 microseconds, interrupt, clear, on */
	st.b	r11, 0[r10]
	ldsr	r0, psw
	cli

	/* Work until the drawing is finished: a xorshift generator writing to RAM */
	li	0x2545F491, r6
	li	WRAM + WORK, r7
Main:
	mov	r6, r8
	shl	13, r8
	xor	r8, r6
	mov	r6, r8
	shr	17, r8
	xor	r8, r6
	mov	r6, r8
	shl	5, r8
	xor	r8, r6
	st.w	r6, 0[r7]
	add	4, r7
	andi	0x0FFF, r7, r8
	or	r21, r8
	ori	WORK, r8, r7
	ld.w	DONE[r21], r8
	cmp	r0, r8
	be	Main
	st.w	r0, DONE[r21]
	jal	NextFrame
	br	Main

/* The frame's work: the affine and H-bias parameters, the objects, the sound */
NextFrame:
	mov	r31, r29
	ld.w	FRAME[r21], r9		/* r9: the frame */
	li	Sine, r19		/* r19: the sine table */

	/* Affine: rotate slowly around the screen's centre, which shows the map's (256, 256): an eighth of a sine-table
	   step a frame (a turn every 41 seconds), the sine interpolated between steps so the turn is smooth */
	mov	r9, r23
	shr	3, r23			/* r23: the angle's step */
	andi	7, r9, r24		/* r24: eighths of the next step */
	isine	0, r11			/* r11: sine, 7.9 fixed */
	isine	64, r12			/* r12: cosine */
	li	AFFINE_PARAMS, r13
	li	-112, r14		/* line - 112 */
1:	/* MX = 2048 + (-192 cos - dy sin) / 64, MY = 2048 + (-192 sin + dy cos) / 64, in 13.3 */
	li	-192, r15
	mul	r12, r15
	mov	r14, r16
	mul	r11, r16
	sub	r16, r15
	sar	6, r15
	addi	2048, r15, r15
	st.h	r15, 0[r13]
	li	-192, r15
	mul	r11, r15
	mov	r14, r16
	mul	r12, r16
	add	r16, r15
	sar	6, r15
	addi	2048, r15, r15
	st.h	r15, 4[r13]
	st.h	r12, 6[r13]		/* DX */
	st.h	r11, 8[r13]		/* DY */
	addi	16, r13, r13
	add	1, r14
	li	112, r15
	cmp	r15, r14
	bne	1b

	/* H-bias: each line of the top half shifted along a gentle wave, moving a step a frame */
	li	HBIAS_PARAMS, r13
	mov	r0, r14			/* line */
1:	mov	r14, r10
	shl	2, r10
	add	r9, r10
	andi	0xFF, r10, r10
	add	r19, r10
	ld.b	0[r10], r15
	andi	0xFF, r15, r15
	shr	4, r15
	add	-8, r15
	st.h	r15, 0[r13]
	st.h	r15, 2[r13]
	add	4, r13
	add	1, r14
	li	112, r15
	cmp	r15, r14
	bne	1b
	/* The H-bias layer scrolls down, a pixel every other frame */
	li	WORLDS + 30 * 32, r10
	mov	r9, r11
	shr	1, r11
	st.h	r11, 12[r10]		/* MY */

	/* Objects: a 32 x 8 grid of balls four deep (the first object left out), rows swaying, columns bobbing */
	li	OAM + 8, r13
	li	1, r14			/* object */
1:	andi	31, r14, r15		/* column */
	mov	r14, r16
	shr	5, r16
	andi	7, r16, r16		/* row */
	/* X = column * 12 + sine(frame * 2 + row * 32) / 32 */
	mov	r16, r10
	shl	5, r10
	add	r9, r10
	add	r9, r10
	andi	0xFF, r10, r10
	add	r19, r10
	ld.b	0[r10], r17
	andi	0xFF, r17, r17
	shr	5, r17
	mov	r15, r10
	shl	2, r10
	add	r10, r17
	add	r10, r17
	add	r10, r17
	st.h	r17, 0[r13]
	/* Y = row * 24 + 8 + sine(frame * 3 + column * 8) / 64 */
	mov	r15, r10
	shl	3, r10
	add	r9, r10
	add	r9, r10
	add	r9, r10
	andi	0xFF, r10, r10
	add	r19, r10
	ld.b	0[r10], r17
	andi	0xFF, r17, r17
	shr	6, r17
	mov	r16, r10
	shl	3, r10
	add	r10, r17
	add	r10, r17
	add	r10, r17
	add	8, r17
	st.h	r17, 4[r13]
	add	8, r13
	add	1, r14
	li	1024, r10
	cmp	r10, r14
	bne	1b

	jal	Sound
	jmp	[r29]

/* A note on every channel, each at its own pace, from the frame in r9 */
Sound:
	/* Channel 1: a melody, a note every eight frames, fading */
	andi	7, r9, r10
	cmp	r0, r10
	bne	1f
	mov	r9, r10
	shr	2, r10
	andi	0x0E, r10, r10
	li	Notes, r11
	add	r10, r11
	ld.h	0[r11], r12
	st.b	r12, SxFQL[r22]
	shr	8, r12
	st.b	r12, SxFQH[r22]
	li	0xFF, r12
	st.b	r12, SxLRV[r22]
	li	0xF1, r12		/* full, fading */
	st.b	r12, SxEV0[r22]
	li	0x01, r12
	st.b	r12, SxEV1[r22]
	li	0x80, r12
	st.b	r12, SxINT[r22]
	/* Channel 2: a harmony, at the same time */
	addi	4, r10, r10
	andi	0x0E, r10, r10
	li	Notes, r11
	add	r10, r11
	ld.h	0[r11], r12
	st.b	r12, 0x40 + SxFQL[r22]
	shr	8, r12
	st.b	r12, 0x40 + SxFQH[r22]
	li	0xAA, r12
	st.b	r12, 0x40 + SxLRV[r22]
	li	0xC2, r12
	st.b	r12, 0x40 + SxEV0[r22]
	li	0x01, r12
	st.b	r12, 0x40 + SxEV1[r22]
	li	0x80, r12
	st.b	r12, 0x40 + SxINT[r22]
1:	/* Channels 3-5 every 32 frames: the bass, a pad a fifth up, and a sweep */
	andi	31, r9, r10
	cmp	r0, r10
	bne	2f
	li	854, r12		/* C3 */
	andi	32, r9, r10
	cmp	r0, r10
	be	3f
	li	454, r12		/* G2 */
3:	st.b	r12, 0x80 + SxFQL[r22]
	shr	8, r12
	st.b	r12, 0x80 + SxFQH[r22]
	li	0x80, r12
	st.b	r12, 0x80 + SxINT[r22]
	li	1849, r12		/* G5 */
	st.b	r12, 0xC0 + SxFQL[r22]
	shr	8, r12
	st.b	r12, 0xC0 + SxFQH[r22]
	li	0x80, r12
	st.b	r12, 0xC0 + SxINT[r22]
	li	1600, r12
	st.b	r12, 0x100 + SxFQL[r22]
	shr	8, r12
	st.b	r12, 0x100 + SxFQH[r22]
	li	0x80, r12
	st.b	r12, 0x100 + SxINT[r22]
2:	/* Channel 6: noise, a beat every four frames */
	andi	3, r9, r10
	cmp	r0, r10
	bne	4f
	li	0x77, r12
	st.b	r12, 0x140 + SxLRV[r22]
	li	0x20, r12
	st.b	r12, 0x140 + SxFQL[r22]
	li	0x07, r12
	st.b	r12, 0x140 + SxFQH[r22]
	li	0xF2, r12
	st.b	r12, 0x140 + SxEV0[r22]
	li	0x31, r12		/* envelope on, tap 3 */
	st.b	r12, 0x140 + SxEV1[r22]
	li	0x80, r12
	st.b	r12, 0x140 + SxINT[r22]
4:	jmp	[r31]

/* Copies r12 halfwords from r10 to r11 */
CopyHalfwords:
	ld.h	0[r10], r13
	st.h	r13, 0[r11]
	add	2, r10
	add	2, r11
	add	-1, r12
	bne	CopyHalfwords
	jmp	[r31]

/* Fills r11 halfwords from r10 with r12 */
FillHalfwords:
	st.h	r12, 0[r10]
	add	2, r10
	add	-1, r11
	bne	FillHalfwords
	jmp	[r31]

/* The VIP's interrupt: drawing finished, so the frame's work can start */
VipInterrupt:
	add	-12, sp
	st.w	r10, 0[sp]
	st.w	r11, 4[sp]
	st.w	r12, 8[sp]
	li	VIP, r10
	ld.h	INTPND[r10], r11
	st.h	r11, INTCLR[r10]
	li	WRAM, r10
	ld.w	FRAME[r10], r11
	add	1, r11
	st.w	r11, FRAME[r10]
	li	1, r11
	st.w	r11, DONE[r10]
	/* The next frame starts with the H-bias layer's palette back at the start, and the timer restarted, so its
	   changes fall at the same place every frame and the bands stay still */
	st.w	r0, TICK[r10]
	li	TCR, r10
	st.b	r0, 0[r10]
	li	TLR, r10
	li	2, r11
	st.b	r11, 0[r10]
	li	TCR, r10
	li	0x1D, r11
	st.b	r11, 0[r10]
	ld.w	0[sp], r10
	ld.w	4[sp], r11
	ld.w	8[sp], r12
	add	12, sp
	reti

/* The timer's interrupt, about once a block: the H-bias layer's palette changes */
TimerInterrupt:
	add	-12, sp
	st.w	r10, 0[sp]
	st.w	r11, 4[sp]
	st.w	r12, 8[sp]
	li	TCR, r10
	li	0x1D, r11
	st.b	r11, 0[r10]
	li	WRAM, r10
	ld.w	TICK[r10], r11
	add	1, r11
	st.w	r11, TICK[r10]
	andi	3, r11, r11
	li	Bands, r12
	add	r12, r11
	ld.b	0[r11], r11
	li	VIP, r10
	st.h	r11, GPLT0 + 2[r10]
	ld.w	0[sp], r10
	ld.w	4[sp], r11
	ld.w	8[sp], r12
	add	12, sp
	reti

/* Any other exception: carry on */
Ignore:
	reti

/* The background's tiles by (row mod 4, column mod 2) */
BandTiles:
	.byte	TILE_BG, TILE_BG, TILE_BG + 2, TILE_BG + 3, TILE_BG + 1, TILE_BG + 1, TILE_BG + 6, TILE_BG + 7
Title:
	.asciz	"RETROASSEMBLY VIRTUAL BOY STRESS TEST"
/* The palettes the timer writes: all the same, so the writes cost the VIP and CPU their time without anything on
   screen changing (a band changing palette mid-frame reads as strobing on the Virtual Boy's display) */
Bands:
	.byte	0x98, 0x98, 0x98, 0x98
	.balign	2
/* Channel frequencies (2048 - 156250 / Hz): C5 D5 E5 F5 G5 A5 B5 C6 */
Notes:
	.hword	1749, 1782, 1811, 1824, 1849, 1870, 1890, 1899
/* Waveforms, 32 6-bit samples each: square, saw, triangle, sine, narrow pulse */
Waves:
	.byte	63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63
	.byte	0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
	.byte	0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30
	.byte	32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62
	.byte	0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60
	.byte	63, 59, 55, 51, 47, 43, 39, 35, 31, 27, 23, 19, 15, 11, 7, 3
	.byte	32, 38, 44, 49, 54, 58, 61, 62, 63, 62, 61, 58, 54, 49, 44, 38
	.byte	32, 26, 20, 15, 10, 6, 3, 2, 1, 2, 3, 6, 10, 15, 20, 26
	.byte	63, 63, 63, 63, 63, 63, 63, 63, 0, 0, 0, 0, 0, 0, 0, 0
	.byte	0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
	.balign	2
ColumnTable:
	.include "build/columns.inc"
Sine:
	.include "build/sine.inc"
	.balign	2
Font:
	.include "build/font.inc"
FontEnd:

/* The header and the interrupt vectors, in the ROM's last 544 bytes (a 128 KB ROM) */
	.org	0x1FDE0
	.ascii	"RA STRESS TEST      "	/* title, 20 bytes */
	.byte	0, 0, 0, 0, 0		/* reserved */
	.ascii	"RA"			/* maker */
	.ascii	"STRS"			/* game */
	.byte	0			/* version */
	.org	0x1FE00
	jr	Ignore			/* game pad */
	.org	0x1FE10
	jr	TimerInterrupt
	.org	0x1FE20
	jr	Ignore			/* expansion */
	.org	0x1FE30
	jr	Ignore			/* link */
	.org	0x1FE40
	jr	VipInterrupt
	.org	0x1FF60
	jr	Ignore			/* floating point */
	.org	0x1FF80
	jr	Ignore			/* division by zero */
	.org	0x1FF90
	jr	Ignore			/* illegal opcode */
	.org	0x1FFA0
	jr	Ignore			/* TRAP 0-15 */
	.org	0x1FFB0
	jr	Ignore			/* TRAP 16-31 */
	.org	0x1FFC0
	jr	Ignore			/* address trap */
	.org	0x1FFD0
	jr	Ignore			/* duplexed exception */
	.org	0x1FFF0
	li	_start, r1		/* reset */
	jmp	[r1]
	.org	0x20000
