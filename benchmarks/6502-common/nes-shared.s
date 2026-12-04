; Included, not assembled alone.
; Shared by the NES (MMC3) and Famicom Disk System stress tests: PPU setup, sprites,
; sound and filler work. The including file defines CONSOLE_NAME and the interrupts.

PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
OAMADDR   = $2003
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007
OAMDMA    = $4014

NBANDS    = 24                  ; raster bands of 8 lines, from line 40 down
CTRL_BASE = $88                 ; NMI on, sprites at $1000, background at $0000

.segment "ZEROPAGE"
frame:     .res 1               ; counts NMIs
last:      .res 1
row:       .res 1
col:       .res 1
spr_i:     .res 1
tmp:       .res 1
irq_band:  .res 1
scroll_lo: .res 1
scroll_hi: .res 1

.segment "OAM"
oam:       .res 256

.segment "BSS"
band_x:    .res NBANDS
band_ctrl: .res NBANDS
work:      .res 32

.segment "RODATA"
.align 256
sine_lane: SINE_TABLE 6, 6
sine_x:    SINE_TABLE 110, 124
sine_wave: SINE_TABLE 28, 32
palette:
    .byte $0F,$30,$16,$27, $0F,$10,$06,$16, $0F,$10,$02,$12, $0F,$10,$0A,$1A
    .byte $0F,$30,$16,$27, $0F,$30,$28,$38, $0F,$30,$2C,$3C, $0F,$30,$24,$34
text1:     CENTERED 32, "RETROASSEMBLY"
text2:     CENTERED 32, CONSOLE_NAME
text3:     CENTERED 32, "STRESS TEST"
attr_vals: .byte $00, $00, $55, $AA, $FF, $55, $AA, $FF   ; per row of attributes: stripes
; Square-wave melody, NTSC periods (pentatonic)
melody_lo: .lobytes 427,338,284,253,284,338,380,427,189,213,253,284,126,142,169,189
melody_hi: .hibytes 427,338,284,253,284,338,380,427,189,213,253,284,126,142,169,189

.segment "CODE"

; Palette, both nametables (two screens side by side) and attributes. Rendering must be off.
ppu_fill:
    lda #$3F
    sta PPUADDR
    lda #$00
    sta PPUADDR
    ldx #0
:   lda palette,x
    sta PPUDATA
    inx
    cpx #32
    bne :-
    lda #$20
    sta PPUADDR
    lda #$00
    sta PPUADDR
    jsr fill_nt                 ; $2000, then fall through for $2400, which follows it
fill_nt:
    lda #0
    sta row
@row:
    lda #0
    sta col
@col:
    jsr tile_at
    sta PPUDATA
    inc col
    lda col
    cmp #32
    bne @col
    inc row
    lda row
    cmp #30
    bne @row
    ldx #0
@attr:
    txa
    lsr a
    lsr a
    lsr a
    tay
    lda attr_vals,y
    sta PPUDATA
    inx
    cpx #64
    bne @attr
    rts

; A = background tile at (row, col)
tile_at:
    ldy col
    ldx row
    bne :+
    lda #0
    rts
:   cpx #1
    bne :+
    lda text1,y
    rts
:   cpx #2
    bne :+
    lda text2,y
    rts
:   cpx #3
    bne :+
    lda text3,y
    rts
:   cpx #4
    bne :+
    lda #T_SOLID                ; the bar sprite 0 hits
    rts
:   lda #T_BRICK                ; a brick wall in stripes of colour, waved by the splits
    rts

; Sprites 1-63: eight to a row (the most the PPU shows on a line), in 8 lanes that never
; overlap, so every sprite shows every frame: no flicker.
update_sprites:
    lda #0
    sta spr_i
@loop:
    lda spr_i
    asl a
    asl a
    adc #4                      ; OAM slot = i + 1 (carry clear: i < 64)
    tax
    lda spr_i                   ; y = 42 + lane * 24 + a gentle bob
    and #$F8
    sta tmp
    asl a
    adc tmp                     ; lane * 24
    sta tmp
    adc frame
    tay
    lda sine_lane,y
    clc
    adc tmp
    adc #42
    sta oam+0,x
    lda spr_i
    asl a
    asl a
    asl a
    asl a
    asl a
    adc frame
    adc tmp                     ; each lane a little ahead of the one above
    tay
    lda sine_x,y
    sta oam+3,x
    lda #T_BALL
    sta oam+1,x
    lda spr_i
    and #3
    sta oam+2,x
    inc spr_i
    lda spr_i
    cmp #63
    bne @loop
    rts

; Per-band horizontal scroll for this frame: a wave over a scroll that moves every frame.
compute_bands:
    inc scroll_lo
    bne :+
    inc scroll_hi
:   lda frame
    asl a
    sta tmp
    ldx #0
@b: ldy tmp
    lda sine_wave,y
    clc
    adc scroll_lo
    sta band_x,x
    lda scroll_hi
    adc #0
    and #1
    ora #CTRL_BASE
    sta band_ctrl,x
    lda tmp
    clc
    adc #11
    sta tmp
    inx
    cpx #NBANDS
    bne @b
    rts

; Base scroll for the playfield, set when sprite 0 hits the bar under the title.
split_at_sprite0:
:   bit PPUSTATUS               ; wait for the flag to clear at the end of vblank
    bvs :-
:   lda frame
    cmp last
    bne @late                   ; no hit this frame: give up
    bit PPUSTATUS
    bvc :-
    lda scroll_lo
    sta PPUSCROLL
    lda #0
    sta PPUSCROLL
    lda scroll_hi
    and #1
    ora #CTRL_BASE
    sta PPUCTRL
@late:
    rts

; Spins on arithmetic until the next NMI: the CPU never idles.
busy:
    lda frame
    sta last
@l: ldx #31
@m: lda work,x
    asl a
    bcc :+
    eor #$1D
:   adc #$3B
    sta work,x
    dex
    bpl @m
    lda frame
    cmp last
    beq @l
    sta last
    rts

; All five APU channels. DMC loops our own sample at the highest rate, so its DMA steals
; CPU cycles all the time.
sound_init:
    lda #$0F
    sta $4015
    lda #$BF
    sta $4000
    lda #$08
    sta $4001
    sta $4005
    lda #$7F
    sta $4004
    lda #$FF
    sta $4008
    lda #$3C
    sta $400C
    lda #$4F                    ; DMC: loop, rate 15, no IRQ
    sta $4010
    lda #$40
    sta $4011
    lda #<((dmc_sample - $C000) / 64)
    sta $4012
    lda #(DMC_LEN - 1) / 16
    sta $4013
    lda #$1F
    sta $4015
    rts

sound_frame:
    lda frame
    and #7
    bne @env
    lda frame
    lsr a
    lsr a
    lsr a
    and #15
    tax
    lda melody_lo,x
    sta $4002
    lda melody_hi,x
    ora #$08
    sta $4003
    txa
    eor #8
    tay
    lda melody_lo,y
    sta $4006
    lda melody_hi,y
    ora #$08
    sta $4007
    txa
    eor #4
    tay
    lda melody_lo,y
    sta $400A
    lda melody_hi,y
    ora #$08
    sta $400B
    stx $400E
    lda #$08
    sta $400F
@env:
    lda frame
    and #$0F
    eor #$0F
    ora #$B0
    sta $4000
    lda frame
    lsr a
    and #$0F
    ora #$70
    sta $4004
    rts

; A 4 KB pattern table. Text: colour 1. Bricks: mortar 1, brick 2. Ball: colours 1 and 3.
.macro NES_PATTERN_TABLE
    .repeat FONT_GLYPHS, g
        .repeat 8, r
            .byte .ident(.sprintf("F_%d_%d", g, r))
        .endrep
        .repeat 8, r
            .if g = T_BALL
                .byte .ident(.sprintf("F_%d_%d", g, r)) & $3C
            .elseif g > T_SOLID
                .byte .ident(.sprintf("F_%d_%d", g, r)) ^ $FF
            .else
                .byte 0
            .endif
        .endrep
    .endrep
    .res $1000 - FONT_GLYPHS * 16, 0
.endmacro

DMC_LEN = 257                   ; our own sample: a buzzy wave
.macro DMC_SAMPLE
    .repeat DMC_LEN, i
        .byte <((i & 4) * $3F + (i & 1) * $11)
    .endrep
.endmacro
