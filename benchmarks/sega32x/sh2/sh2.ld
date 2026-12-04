/* The 32X stress test's SH-2 program: all of it, zero-filled data included, copied to SDRAM by the 32X */
OUTPUT_ARCH(sh)
ENTRY(start)
SECTIONS {
  . = 0x06000000;
  .text : { KEEP(*(.start)) *(.text .text.*) *(.rodata .rodata.*) *(.data .data.*) *(.bss .bss.* COMMON) . = ALIGN(4); }
  /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame*) }
}
