# A boot code for running libdragon programs in emulators, our own. libdragon's IPL3 sets up the console's memory as
# the hardware needs, which some emulators (Mupen64Plus among them) never finish; they need none of it. This copies
# the program into memory, clears its uninitialised data, leaves the few facts libdragon's startup reads in DMEM, sets
# the stack, and jumps in. It runs from DMEM, where the console's boot ROM (or an emulator in its place) puts it.
# IMAGE_SIZE, BSS_START, BSS_END, ENTRY and MEMSIZE are given when it's assembled (see make-rom.py)
    .set noreorder
    .set noat
    .text
    .global boot
boot:
    # What libdragon's startup reads from DMEM: the memory size, then (bytes 9 to 11) NTSC, a cold boot, a retail console
    lui     $t0, 0xA400
    li      $t1, MEMSIZE
    sw      $t1, 0($t0)
    li      $t1, 0x00010000
    sw      $t1, 8($t0)

    # The program, from the cartridge just past this boot code, to the start of memory
    lui     $t0, 0xA460
    sw      $zero, 0x00($t0)
    li      $t1, 0x10001000
    sw      $t1, 0x04($t0)
    li      $t1, IMAGE_SIZE - 1
    sw      $t1, 0x0C($t0)
1:  lw      $t1, 0x10($t0)
    andi    $t1, $t1, 3
    bnez    $t1, 1b
    nop

    # Its uninitialised data, cleared
    li      $t0, BSS_START
    li      $t1, BSS_END
2:  sltu    $t2, $t0, $t1
    beqz    $t2, 3f
    nop
    sw      $zero, 0($t0)
    b       2b
    addiu   $t0, $t0, 4
3:
    li      $sp, 0x80000000 + MEMSIZE - 0x10
    li      $t0, ENTRY
    jr      $t0
    nop
