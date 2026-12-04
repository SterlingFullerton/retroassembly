; The Neo Geo Pocket stress test's sound driver for its Z80, assembled with asl. ngp.asm copies it to the Z80's RAM
; (7000h for the TLCS-900H, 0000h for the Z80). It plays a note on every channel whenever
; the frame count the TLCS-900H leaves at 8000h changes, and between notes keeps working through a buffer.

	cpu	z80
	org	0
	di
	ld	sp, 1000h
	ld	c, 0FFh
.z80Loop:
	ld	a, (8000h)
	cp	c
	jr	z, .z80Work
	ld	c, a
	call	.z80Notes
.z80Work:
	ld	hl, 0800h
	ld	b, 64
.z80Busy:
	ld	a, (hl)
	add	a, c
	rlca
	xor	l
	ld	(hl), a
	inc	hl
	djnz	.z80Busy
	jr	.z80Loop

; A tone on each channel and the noise, from the frame count in C
.z80Notes:
	; Tone 0: a melody, a note every eight frames, fading
	ld	a, c
	rrca
	rrca
	rrca
	and	7
	ld	d, 00h
	call	.z80Tone
	ld	a, c
	and	7
	or	90h			; channel 0's volume
	call	.z80Write
	; Tone 1: a harmony
	ld	a, c
	rrca
	rrca
	rrca
	add	a, 2
	and	7
	ld	d, 20h
	call	.z80Tone
	ld	a, c
	and	7
	add	a, 2
	or	0B0h
	call	.z80Write
	; Tone 2: a held bass
	ld	a, c
	rlca
	rlca
	rlca
	and	1
	or	8
	ld	d, 40h
	call	.z80Tone
	ld	a, 0D3h
	call	.z80Write
	; Noise, a beat every four frames
	ld	a, c
	and	3
	jr	nz, .z80NoiseVolume
	ld	a, 0E5h
	call	.z80Write
.z80NoiseVolume:
	ld	a, c
	and	3
	add	a, a
	add	a, a
	or	0F0h
	jp	.z80Write

; Writes note A's period (A indexes the table) to the channel in D (00h, 20h, 40h)
.z80Tone:
	add	a, a
	ld	e, a
	push	de
	ld	d, 0
	ld	hl, .z80Periods
	add	hl, de
	pop	de
	ld	a, (hl)
	and	0Fh
	or	80h
	or	d
	call	.z80Write
	ld	a, (hl)
	inc	hl
	ld	e, (hl)
	; The period's top six bits: (high byte << 4) | (low byte >> 4)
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
	jp	.z80Write

; Writes A to the sound chip, both sides
.z80Write:
	ld	(4000h), a
	ld	(4001h), a
	ret

; Periods (3.072 MHz / 32 / frequency): C5 D5 E5 F5 G5 A5 B5 C6, then the bass's C3 and G2
.z80Periods:
	dw	183, 163, 146, 137, 122, 109, 97, 92
	dw	734, 980
