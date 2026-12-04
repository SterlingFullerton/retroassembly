; RetroAssembly's WonderSwan and WonderSwan Color stress test, assembled with asl. wonderswan/stress.asm includes it
; with COLOR set to 0, wonderswancolor/stress.asm with COLOR set to 1.
;
; Every frame, never halting:
; - all 128 sprites, in four rows of 32, the most the hardware draws on a line
; - screen 1 scrolls slowly in a gentle wave: the horizontal blank timer interrupts on every line to set the next line's scroll
;   and a colour (a shade in black and white)
; - all four sound channels play, the third sweeping, the fourth as noise
; - screen 2 shows the title
; On the WonderSwan Color it runs in 4-bit colour and also copies 2 KB by general DMA every frame. Between frames the
; V30MZ keeps working (a random-number loop writing to RAM), so it never sits idle.
;
; The program is one 64 KB segment at F000h, the last 64 KB of a 128 KB ROM. DS and ES stay 0 (RAM); the ROM's data
; is read through CS.

	cpu	v30

; RAM
INT_BASE	equ	08h		; hardware interrupts use vectors 08h-0Fh
WAVE_RAM		equ	0200h		; the sound channels' four waveforms
SCREEN1		equ	0800h		; the pattern
SCREEN2		equ	1000h		; the title
SPRITE_TABLE		equ	1800h		; 128 sprites
WORK		equ	1A00h		; the random-number loop's output, 512 bytes
FRAME		equ	1C00h
VBLANK_DONE	equ	1C02h
HALF		equ	1C03h		; the frame / 2
STACK_TOP	equ	2000h
	if	COLOR
TILE_RAM		equ	4000h		; 4-bit tiles, 32 bytes each
TILE_SIZE	equ	32
	else
TILE_RAM		equ	2000h		; 2-bit tiles, 16 bytes each
TILE_SIZE	equ	16
	endif
PALETTE_RAM	equ	0FE00h		; colour palettes (WonderSwan Color)

TILE_BG		equ	64
TILE_BALL	equ	68
TILE_BLANK	equ	69
TITLE_PALETTE	equ	4 << 9		; palettes 4-7 have a transparent colour 0 in black and white too

	org	0
Start:
	cli
	cld
	xor	ax, ax
	mov	ds, ax
	mov	es, ax
	mov	ss, ax
	mov	sp, STACK_TOP
	out	00h, al			; display off while setting up
	if	COLOR
	mov	al, 0C0h		; colour, 4-bit planar tiles
	out	60h, al
	endif

	; From ROM: tiles, waveforms, colour palettes
	push	cs
	pop	ds
	mov	si, Font
	mov	di, TILE_RAM
	mov	cx, (FontEnd - Font) / 2
	rep movsw
	mov	si, Waves
	mov	di, WAVE_RAM
	mov	cx, 32
	rep movsw
	if	COLOR
	mov	si, Palettes
	mov	di, PALETTE_RAM
	mov	dx, 16
.palette:
	mov	cx, 4
	rep movsw
	add	di, 24
	dec	dx
	jnz	.palette
	endif
	xor	ax, ax
	mov	ds, ax

	if	COLOR = 0
	; Black and white: the eight shades, then the 16 palettes
	mov	al, 20h
	out	1Ch, al
	mov	al, 64h
	out	1Dh, al
	mov	al, 0A8h
	out	1Eh, al
	mov	al, 0FCh
	out	1Fh, al
	mov	si, MonoPalettes
	mov	dx, 20h
.monoPalette:
	mov	al, cs:[si]
	out	dx, al
	inc	si
	inc	dx
	cmp	dx, 40h
	jne	.monoPalette
	endif

	; Screen 2: transparent, then the title on three solid rows
	mov	di, SCREEN2
	mov	ax, TITLE_PALETTE + TILE_BLANK
	mov	cx, 32 * 32
	rep stosw
	mov	di, SCREEN2 + 15 * 32 * 2
	mov	ax, TITLE_PALETTE
	mov	cx, 3 * 32
	rep stosw
	mov	di, SCREEN2 + (15 * 32 + 7) * 2
	mov	si, Title1
	call	Print
	if	COLOR
	mov	di, SCREEN2 + (16 * 32 + 6) * 2
	else
	mov	di, SCREEN2 + (16 * 32 + 9) * 2
	endif
	mov	si, Title2
	call	Print
	mov	di, SCREEN2 + (17 * 32 + 8) * 2
	mov	si, Title3
	call	Print

	; Screen 1: soft bands joined by gentle hills, each band of four rows in its palette, 0 to 3 and back
	mov	di, SCREEN1
	xor	dx, dx			; DH row, DL column
.cell:
	mov	bl, dh
	and	bl, 3
	shl	bl, 1
	mov	al, dl
	and	al, 1
	add	bl, al			; (row mod 4) * 2 + column mod 2
	xor	bh, bh
	mov	al, cs:[bx + BandTiles]
	mov	bl, dh
	shr	bl, 2
	and	bl, 7
	mov	ah, cs:[bx + BandPalettes]	; palette in bits 9-12
	stosw
	inc	dl
	cmp	dl, 32
	jne	.cell
	xor	dl, dl
	inc	dh
	cmp	dh, 32
	jne	.cell

	; Sprites: the ball in front of screen 2, palettes 12-15, placed every frame
	mov	di, SPRITE_TABLE
	xor	bx, bx
.sprite:
	mov	ax, bx
	and	ax, 3
	add	ax, 4
	mov	cl, 9
	shl	ax, cl
	or	ax, 2000h + TILE_BALL
	stosw
	xor	ax, ax
	stosw
	inc	bx
	cmp	bx, 128
	jne	.sprite

	; Display: screens and sprites from RAM, no scroll, LCD on
	mov	al, SPRITE_TABLE >> 9
	out	04h, al
	xor	al, al
	out	05h, al
	mov	al, 128
	out	06h, al
	mov	al, ((SCREEN2 >> 11) << 4) | (SCREEN1 >> 11)
	out	07h, al
	xor	al, al
	out	10h, al
	out	11h, al
	out	12h, al
	out	13h, al
	out	01h, al			; background colour 0
	mov	al, 1
	out	14h, al
	mov	al, 07h
	out	00h, al

	; Sound: waveforms in RAM, all channels on, the third sweeping and the fourth noise
	mov	al, WAVE_RAM >> 6
	out	8Fh, al
	mov	al, 1Ch
	out	8Eh, al
	mov	al, 1
	out	8Ch, al
	mov	al, 3
	out	8Dh, al
	mov	al, 0CFh
	out	90h, al
	mov	al, 0Fh
	out	91h, al

	; Interrupts: vertical blank, and the horizontal blank timer on every line
	mov	word ptr [FRAME], 0
	mov	byte ptr [VBLANK_DONE], 0
	mov	al, INT_BASE
	out	0B0h, al
	mov	word ptr [(INT_BASE + 6) * 4], VBlank
	mov	word ptr [(INT_BASE + 6) * 4 + 2], 0F000h
	mov	word ptr [(INT_BASE + 7) * 4], HBlank
	mov	word ptr [(INT_BASE + 7) * 4 + 2], 0F000h
	mov	ax, 1
	out	0A4h, ax
	mov	al, 03h			; horizontal blank timer on, repeating
	out	0A2h, al
	mov	al, 0FFh
	out	0B6h, al
	mov	al, 0C0h		; vertical blank and horizontal blank timer
	out	0B2h, al
	sti

	; Work until the vertical blank: a xorshift generator writing to RAM
	mov	bx, WORK
	mov	dx, 0ACE1h
Main:
	mov	ax, dx
	mov	cl, 7
	shl	ax, cl
	xor	dx, ax
	mov	ax, dx
	mov	cl, 9
	shr	ax, cl
	xor	dx, ax
	mov	ax, dx
	mov	cl, 8
	shl	ax, cl
	xor	dx, ax
	mov	[bx], dx
	add	bx, 2
	and	bx, 01FFh
	or	bx, WORK
	cmp	byte ptr [VBLANK_DONE], 0
	je	Main
	mov	byte ptr [VBLANK_DONE], 0
	push	bx
	push	dx
	call	MoveSprites
	pop	dx
	pop	bx
	jmp	Main

; Places the 128 sprites: four rows of 32, each row bobbing, each sprite swaying
MoveSprites:
	mov	di, SPRITE_TABLE + 2
	xor	dh, dh			; row
.row:
	mov	bl, [FRAME]
	mov	al, dh
	shl	al, 6
	add	bl, al
	xor	bh, bh
	mov	al, cs:[bx + Sine]
	shr	al, 4			; 0..15
	mov	ch, al
	mov	al, dh
	mov	ah, 28
	mul	ah			; row * 28
	add	al, ch
	add	al, 4
	mov	ch, al			; the row's Y
	xor	dl, dl			; column
.column:
	mov	bl, dl
	shl	bl, 3
	add	bl, [FRAME]
	xor	bh, bh
	mov	al, cs:[bx + Sine]
	shr	al, 6			; 0..3
	mov	ah, dl
	shl	ah, 3
	sub	ah, dl			; column * 7
	add	ah, al
	mov	[di], ch		; Y
	mov	[di + 1], ah		; X
	add	di, 4
	inc	dl
	cmp	dl, 32
	jne	.column
	inc	dh
	cmp	dh, 4
	jne	.row
	ret

VBlank:
	push	ax
	push	bx
	push	cx
	push	dx
	; Acknowledged first and interrupts back on, so the line interrupts keep coming while this runs
	mov	al, 40h
	out	0B6h, al
	sti
	inc	word ptr [FRAME]
	mov	ax, [FRAME]
	shr	ax, 1
	mov	[HALF], al		; the wave moves a step every other frame
	shr	ax, 1
	out	11h, al			; screen 1 scrolls down a pixel every four frames
	call	Sound
	if	COLOR
	; 2 KB from ROM to unused RAM by general DMA
	mov	ax, Sine
	out	40h, ax
	mov	al, 0Fh
	out	42h, al
	mov	ax, 8000h
	out	44h, ax
	mov	ax, 2048
	out	46h, ax
	mov	al, 80h
	out	48h, al
	endif
	mov	byte ptr [VBLANK_DONE], 1
	pop	dx
	pop	cx
	pop	bx
	pop	ax
	iret

; Each line: screen 1's scroll for the next line from a wave, and a colour or shade. The line interrupt comes after
; a line is drawn, so the values are worked out for the next line (after the last, 158, comes line 0)
HBlank:
	push	ax
	push	bx
	in	al, 02h			; the line just drawn
	inc	al
	cmp	al, 159
	jb	.next
	xor	al, al
.next:
	mov	ah, al			; the next line
	add	al, [HALF]
	mov	bl, al
	xor	bh, bh
	mov	al, cs:[bx + Sine]
	shr	al, 4
	out	10h, al			; screen 1 X: a gentle wave, 0-15 pixels
	if	COLOR
	shl	bx, 1
	mov	ax, cs:[bx + Rainbow]
	mov	[PALETTE_RAM + 2], ax	; palette 0, colour 1
	else
	mov	al, ah
	shr	al, 1
	and	al, 10h			; light grey, a shade darker every other band of 32 lines
	or	al, 10h
	out	20h, al			; palette 0, colour 1
	endif
	mov	al, 80h
	out	0B6h, al
	pop	bx
	pop	ax
	iret

; A note on each channel, each at its own pace, from the frame count
Sound:
	mov	dx, [FRAME]
	; Channel 1: a melody, a note every eight frames, fading
	mov	bl, dl
	shr	bl, 1
	shr	bl, 1
	and	bl, 0Eh
	xor	bh, bh
	mov	ax, cs:[bx + Notes]
	out	80h, ax
	mov	al, dl
	and	al, 7
	mov	ah, 15
	sub	ah, al
	sub	ah, al
	shr	ah, 1			; 7..0
	mov	al, ah
	mov	cl, 4
	shl	ah, cl
	or	al, ah
	out	88h, al
	; Channel 2: a harmony
	add	bl, 4
	and	bl, 0Eh
	mov	ax, cs:[bx + Notes]
	out	82h, ax
	mov	al, 66h
	out	89h, al
	; Channel 3: the bass, sweeping up from a new note every 32 frames
	test	dl, 31
	jnz	.noise
	mov	ax, 1314		; C3
	test	dl, 32
	jz	.bass
	mov	ax, 1068		; G2
.bass:
	out	84h, ax
	mov	al, 77h
	out	8Ah, al
.noise:
	; Channel 4: noise, a beat every four frames
	mov	ax, 07F0h
	out	86h, ax
	mov	al, dl
	and	al, 3
	mov	ah, 3
	sub	ah, al
	mov	al, ah
	shl	al, 1
	mov	ah, al
	mov	cl, 4
	shl	ah, cl
	or	al, ah
	out	8Bh, al
	ret

; Writes the zero-ended text at CS:SI to the screen at DI
Print:
	mov	al, cs:[si]
	inc	si
	or	al, al
	jz	.done
	sub	al, 32
	xor	ah, ah
	or	ax, TITLE_PALETTE
	stosw
	jmp	Print
.done:
	ret

; The background's tiles by (row mod 4, column mod 2), and each band's palette (bits 9-12 of a map entry, high byte)
; by (row / 4) mod 8
BandTiles:
	db	TILE_BG, TILE_BG, TILE_BG + 2, TILE_BG + 3, TILE_BG + 1, TILE_BG + 1, TILE_BG + 6, TILE_BG + 7
BandPalettes:
	db	0 << 1, 1 << 1, 2 << 1, 3 << 1, 3 << 1, 2 << 1, 1 << 1, 0 << 1

Title1:
	db	"RETROASSEMBLY", 0
	if	COLOR
Title2:
	db	"WONDERSWAN COLOR", 0
	else
Title2:
	db	"WONDERSWAN", 0
	endif
Title3:
	db	"STRESS TEST", 0

; Channel frequencies (2048 - 96000 / Hz): C5 D5 E5 F5 G5 A5 B5 C6
Notes:
	dw	1865, 1885, 1902, 1911, 1926, 1939, 1951, 1956

; Waveforms, 32 4-bit samples each: square, saw, triangle, and one for the noise channel
Waves:
	db	0FFh, 0FFh, 0FFh, 0FFh, 0FFh, 0FFh, 0FFh, 0FFh, 0, 0, 0, 0, 0, 0, 0, 0
	db	10h, 32h, 54h, 76h, 98h, 0BAh, 0DCh, 0FEh, 10h, 32h, 54h, 76h, 98h, 0BAh, 0DCh, 0FEh
	db	10h, 32h, 54h, 76h, 98h, 0BAh, 0DCh, 0FEh, 0EFh, 0CDh, 0ABh, 89h, 67h, 45h, 23h, 01h
	db	0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h, 0F0h

	if	COLOR
; Colours 0-3 of the 16 palettes (0RGB), soft: 0-3 the bands' dusk blues, darker to lighter, 4 the title, 12-15 the
; sprites (pastels)
Palettes:
	dw	0000h, 0458h, 0568h, 0446h
	dw	0000h, 0679h, 0689h, 0446h
	dw	0000h, 078Ah, 089Ah, 0446h
	dw	0000h, 089Ah, 09ABh, 0446h
	dw	0000h, 0234h, 0000h, 0CCDh
	dw	0, 0, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0
	dw	0000h, 0DA9h, 0EDCh, 0986h
	dw	0000h, 0ACAh, 0CDCh, 0787h
	dw	0000h, 0BADh, 0DDEh, 0879h
	dw	0000h, 09BDh, 0CDEh, 0789h
	else
; Black and white palettes: colours 0-1 then 2-3 for each, as indexes into the shades (0 white, 7 black)
MonoPalettes:
	db	10h, 32h, 20h, 43h, 20h, 43h, 10h, 32h
	db	50h, 01h, 00h, 00h, 00h, 00h, 00h, 00h
	db	00h, 00h, 00h, 00h, 00h, 00h, 00h, 00h
	db	20h, 40h, 30h, 50h, 20h, 40h, 30h, 50h
	endif

	if	COLOR
Rainbow:
	include	"build/rainbow.inc"
	endif

Sine:
	include	"build/sine.inc"

Font:
	include	"build/font.inc"
FontEnd:

; The footer, in the last 16 bytes of the ROM; wonderswan-rom.py fills in the checksum
	org	0FFF0h
	db	0EAh			; JMP FAR F000:Start
	dw	Start, 0F000h
	db	0			; maintenance
	db	0			; publisher
	db	COLOR			; needs a WonderSwan Color
	db	0			; game
	db	0			; version
	db	0			; ROM size: 1 Mbit
	db	0			; no save memory
	db	04h			; horizontal, 16-bit bus, 1-cycle ROM
	db	0			; no clock
	dw	0			; checksum
