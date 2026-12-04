; RetroAssembly NES / Famicom stress test (MMC3). See ../README.md.
;
; Every frame: OAM DMA of 64 sprites (8 on a line, the PPU's most, never flickering), a
; sprite-0 split under the title, then an MMC3 scanline IRQ every 8 lines changing the
; horizontal scroll (24 raster splits), all five APU channels including looping DMC, and
; the CPU never idles.

.include "font.s"
.include "text-and-sine.s"

.define CONSOLE_NAME "NES"

.segment "HEADER"
    .byte $4E, $45, $53, $1A    ; "NES" EOF
    .byte 2                     ; 2 x 16 KB PRG ROM
    .byte 1                     ; 1 x 8 KB CHR ROM
    .byte $40                   ; mapper 4 (low nibble), mirroring set by the mapper
    .byte $00                   ; mapper 4 (high nibble), iNES 1.0
    .res 8, 0

.include "nes-shared.s"

MMC3_BANK_SELECT = $8000
MMC3_BANK_DATA   = $8001
MMC3_MIRRORING   = $A000
MMC3_PRG_RAM     = $A001
MMC3_IRQ_LATCH   = $C000
MMC3_IRQ_RELOAD  = $C001
MMC3_IRQ_OFF     = $E000
MMC3_IRQ_ON      = $E001

.segment "DMC"
dmc_sample: DMC_SAMPLE

.segment "RODATA"
; R0-R5: CHR 1 KB banks 0-7 in order. R6, R7: PRG banks 0, 1 at $8000, $A000.
mmc3_banks: .byte 0, 2, 4, 5, 6, 7, 0, 1

.segment "CODE"
reset:
    sei
    cld
    ldx #$40
    stx $4017                   ; no APU frame IRQ
    ldx #$FF
    txs
    inx
    stx PPUCTRL
    stx PPUMASK
    stx $4010
    stx MMC3_IRQ_OFF
    bit PPUSTATUS
:   bit PPUSTATUS               ; PPU warm-up: first vblank
    bpl :-
    txa
:   sta $00,x
    sta $0100,x
    sta $0300,x
    sta $0400,x
    sta $0500,x
    sta $0600,x
    sta $0700,x
    inx
    bne :-
    lda #$FF
:   sta oam,x                   ; all sprites off screen
    inx
    bne :-
    ldx #0                      ; MMC3: PRG mode 0 ($C000-$FFFF fixed), CHR in order
:   stx MMC3_BANK_SELECT
    lda mmc3_banks,x
    sta MMC3_BANK_DATA
    inx
    cpx #8
    bne :-
    lda #0
    sta MMC3_MIRRORING          ; vertical: two screens side by side
    lda #$80
    sta MMC3_PRG_RAM
:   bit PPUSTATUS               ; second vblank: PPU ready
    bpl :-

    jsr ppu_fill
    jsr sound_init
    lda #33                     ; sprite 0 on the bar under the title
    sta oam+0
    lda #T_SOLID
    sta oam+1
    lda #$20
    sta oam+2
    lda #200
    sta oam+3
    jsr update_sprites
    jsr compute_bands
:   bit PPUSTATUS
    bpl :-
    lda #CTRL_BASE
    sta PPUCTRL
    cli

main:
    jsr busy
    jsr split_at_sprite0
    jsr update_sprites
    jmp main

nmi:
    pha
    txa
    pha
    tya
    pha
    lda #0
    sta OAMADDR
    lda #>oam
    sta OAMDMA
    lda #$3F                    ; one palette entry, written every frame
    sta PPUADDR
    lda #$05
    sta PPUADDR
    lda frame                   ; (a new hue about twice a second)
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    ora #$10
    sta PPUDATA
    lda #CTRL_BASE
    sta PPUCTRL
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #%00011110              ; show background and sprites, left column too
    sta PPUMASK
    sta MMC3_IRQ_OFF            ; first IRQ near line 40, then every 8 lines
    lda #39
    sta MMC3_IRQ_LATCH
    sta MMC3_IRQ_RELOAD
    sta MMC3_IRQ_ON
    lda #0
    sta irq_band
    jsr compute_bands
    jsr sound_frame
    inc frame
    pla
    tay
    pla
    tax
    pla
    rti

irq:
    pha
    txa
    pha
    sta MMC3_IRQ_OFF            ; acknowledge
    lda #7
    sta MMC3_IRQ_LATCH
    ldx irq_band
    bit PPUSTATUS               ; reset the write toggle
    lda band_x,x
    sta PPUSCROLL
    sta PPUSCROLL
    lda band_ctrl,x
    sta PPUCTRL
    inx
    stx irq_band
    cpx #NBANDS
    bcs :+
    sta MMC3_IRQ_ON
:   pla
    tax
    pla
    rti

.segment "VECTORS"
    .word nmi, reset, irq

.segment "CHARS"
    NES_PATTERN_TABLE           ; $0000: background
    NES_PATTERN_TABLE           ; $1000: sprites
