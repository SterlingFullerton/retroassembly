/* The 32X stress test's 68000 program: ROM where the 68000 sees the cartridge once the 32X is on, data in work RAM */
OUTPUT_ARCH(m68k)
ENTRY(_start)
MEMORY {
  rom (rx) : ORIGIN = 0x880000, LENGTH = 0x80000
  ram (rwx) : ORIGIN = 0xFF0000, LENGTH = 0xFE00
}
SECTIONS {
  .text : { KEEP(*(.header)) *(.text .text.*) *(.rodata .rodata.*) . = ALIGN(4); } > rom
  .data : { __data_start = .; *(.data .data.*) . = ALIGN(4); __data_end = .; } > ram AT > rom
  __data_load = LOADADDR(.data);
  .bss (NOLOAD) : { __bss_start = .; *(.bss .bss.* COMMON) . = ALIGN(4); __bss_end = .; } > ram
  /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame*) }
}
