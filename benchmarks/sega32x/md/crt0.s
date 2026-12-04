| The start of the 32X stress test's ROM, for the 68000: its vectors, the cartridge header, the jump table the 32X's
| own vectors lead to, the 32X header (where the SH-2s' program is and where they start), and the code that turns the
| 32X on. Linked at 0x880000, where the cartridge appears once the 32X is on; before that it is at 0
	.section .header,"ax"
	.global _start

| Before the 32X is on, the cartridge's own vectors: only the reset ones are used
	.long	0x00FFFE00, 0x3F0
	.rept	62
	.long	0x3F0
	.endr

| 0x100: the cartridge header
	.ascii	"SEGA 32X        "
	.ascii	"RETROASSEMBLY   "
	.ascii	"RETROASSEMBLY 32X STRESS TEST                   "
	.ascii	"RETROASSEMBLY 32X STRESS TEST                   "
	.ascii	"GM 00000000-00"
	.word	0
	.ascii	"J               "
	.long	0, 0x7FFFF, 0xFF0000, 0xFFFFFF
	.ascii	"            "
	.ascii	"            "
	.ascii	"                                        "
	.ascii	"JUE             "

| 0x200: once the 32X is on, its vector n leads to 0x880200 + 6 (n - 1)
	.macro	JUMP target
	jmp	(\target).l
	.endm
	JUMP	_start		| 1: reset
	.rept	27		| 2-28: errors
	JUMP	Trap
	.endr
	JUMP	Trap		| 29: level 5
	JUMP	VInt		| 30: level 6, the vertical blank
	.rept	17		| 31-47
	JUMP	Trap
	.endr

| 0x3C0: the 32X header
	.org	0x3C0
	.ascii	"MARS CHECK MODE "
	.long	0				| version
	.long	Sh2Program - 0x880000		| the SH-2s' program in the ROM...
	.long	0				| ...copied to the start of SDRAM...
	.long	Sh2ProgramEnd - Sh2Program	| ...this long
	.long	0x06000000			| master SH-2 starts here
	.long	0x06000040			| slave SH-2 starts here
	.long	0x06000100			| master's vectors
	.long	0x06000100			| slave's vectors

| 0x3F0: reset, still at the low addresses
	.org	0x3F0
Reset:
	move.w	#0x2700, %sr
	move.b	0xA10001, %d0		| TMSS: say SEGA if the console asks
	andi.b	#0x0F, %d0
	beq.s	1f
	move.l	#0x53454741, 0xA14000
1:	move.b	#1, 0xA15101		| the 32X on (its SH-2s still held in reset)
	jmp	(_start).l		| into the cartridge at 0x880000

_start:
	move.w	#0x2700, %sr
	move.l	#0x00FFFE00, %sp
	lea	__data_load, %a0	| .data from ROM, then .bss cleared
	lea	__data_start, %a1
	move.l	#__data_end, %d0
	sub.l	%a1, %d0
	lsr.l	#1, %d0
	bra.s	2f
1:	move.w	(%a0)+, (%a1)+
2:	dbra	%d0, 1b
	lea	__bss_start, %a1
	move.l	#__bss_end, %d0
	sub.l	%a1, %d0
	lsr.l	#1, %d0
	bra.s	4f
3:	clr.w	(%a1)+
4:	dbra	%d0, 3b
	jsr	main
Trap:
	bra.s	Trap

	.section .rodata
	.balign	4
Sh2Program:
	.incbin	"build/sh2.bin"
	.balign	4
Sh2ProgramEnd:

| The horizontal interrupt, at the end of every line: the next line's vertical scroll for both planes and its backdrop
| colour, from the Raster entry rasterNext points to (see main.c). In assembly so it takes as little of each line as it
| can; the vertical interrupt, due as the last line ends, waits until it is done
	.text
	.global	HInt
HInt:
	move.w	#0x2700, %sr
	move.l	%a0, -(%sp)
	movea.l	rasterNext, %a0
	move.l	#0x40000010, 0xC00004	| VSRAM 0
	move.l	(%a0)+, 0xC00000
	move.l	#0xC0000000, 0xC00004	| CRAM 0
	move.w	(%a0)+, 0xC00000
	addq.l	#2, %a0			| a Raster is 8 bytes
	move.l	%a0, rasterNext
	movea.l	(%sp)+, %a0
	rte

	.bss
	.balign	2
	.global	rasterNext
rasterNext:
	.long	0
