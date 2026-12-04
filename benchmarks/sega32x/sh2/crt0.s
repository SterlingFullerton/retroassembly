! The SH-2s' program starts here, copied by the 32X to the start of SDRAM (0x06000000): the master's entry, the
! slave's at 0x40, and the vectors both use at 0x100
	.section .start,"ax"
	.global	start
start:
	mov.l	master_stack, r15
	mov.l	master_main, r0
	jmp	@r0
	nop
	.balign	4
master_stack:	.long	0x06040000
master_main:	.long	_master_main

	.org	0x40
	mov.l	slave_stack, r15
	mov.l	slave_main, r0
	jmp	@r0
	nop
	.balign	4
slave_stack:	.long	0x0603E000
slave_main:	.long	_slave_main

! Every exception and interrupt stops here; none is expected, as both keep interrupts masked
	.org	0x100
	.rept	128
	.long	trap
	.endr
trap:
	bra	trap
	nop
