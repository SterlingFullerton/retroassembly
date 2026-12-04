/* The horizontal interrupt of the Genesis / Mega Drive stress test, at the end of every line: the next line's
   vertical scroll for both planes and its backdrop colour, from the Raster entry rasterNext points to (see main.c).
   In assembly so it takes as little of each line as it can */
	.globl	hintRaster
hintRaster:
	move.w	#0x2700, %sr			/* the vertical interrupt, due as the last line ends, waits */
	move.l	%a0, -(%sp)
	movea.l	rasterNext, %a0
	move.l	#0x40000010, 0xC00004		/* VSRAM 0 */
	move.l	(%a0)+, 0xC00000
	move.l	#0xC0000000, 0xC00004		/* CRAM 0 */
	move.w	(%a0)+, 0xC00000
	addq.l	#2, %a0				/* a Raster is 8 bytes */
	move.l	%a0, rasterNext
	movea.l	(%sp)+, %a0
	rte

/* Where the next line's entry is: set to the frame's first by the vertical interrupt (main.c), stepped here */
	.bss
	.balign	2
	.globl	rasterNext
rasterNext:
	.long	0
