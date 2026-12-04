; RetroAssembly PC Engine / TurboGrafx-16 stress test. See ../README.md.
;
; Every frame, with the CPU at 7.16 MHz and never idle:
; - 64 16x16 sprites in 4 lanes of 16 (the most on a line), steady, 512 bytes copied to
;   VRAM every frame;
; - the title on a background that scrolls; a raster interrupt every 8 lines from line 32
;   changes the horizontal scroll and a palette colour (24 splits);
; - all six PSG channels: five wavetable voices (one noise) and channel 0 playing samples
;   (DDA), one written by the timer interrupt 3,500 times a second.

.include "font.s"
.include "text-and-sine.s"

VDC      = $0200                ; status / register select (mirror of $0000, kept out of zero page)
VDC_LO   = $0202
VDC_HI   = $0203
VCE_CTRL = $0400
VCE_ADDR = $0402
VCE_DATA = $0404
PSG_CH   = $0800
PSG_MAIN = $0801
PSG_FLO  = $0802
PSG_FHI  = $0803
PSG_CTRL = $0804
PSG_PAN  = $0805
PSG_WAVE = $0806
PSG_NOISE = $0807
PSG_LFOC = $0809
TIMER_RELOAD = $0C00
TIMER_CTRL   = $0C01
IRQ_DISABLE  = $1402
IRQ_ACK      = $1403

NBANDS    = 24
FIRST_RCR = 64 + 32             ; raster counter of line 32
CR_VALUE  = $CC                 ; raster and vblank interrupts, sprites and background on
SAT_VRAM  = $7F00
SPR_VRAM  = $4000               ; sprite pattern: SPR_VRAM / 32 = $200
FONT_VRAM = $1000               ; tile k: FONT_VRAM / 16 + k

.macro VDC_REG reg, value
    st0 #reg
    st1 #<(value)
    st2 #>(value)
.endmacro

.segment "ZEROPAGE"
frame:   .res 1
last:    .res 1
band:    .res 1
spr_i:   .res 1
tmp:     .res 2
ptr:     .res 2
row:     .res 1
col:     .res 1
dda:     .res 1
scroll:  .res 2
work:    .res 1
status:  .res 1
slow:    .res 1

.segment "BSS"
sat_buf: .res 512
band_lo: .res NBANDS
band_hi: .res NBANDS
band_col: .res NBANDS

.segment "RODATA"
sine_x:  SINE_TABLE 112, 112
sine_lane: SINE_TABLE 6, 6
lane_y:  .byte 48, 92, 136, 180
wave:    SINE_TABLE 30, 32
text1:   CENTERED 32, "RETROASSEMBLY PC ENGINE"
text2:   CENTERED 32, "STRESS TEST"
band_grad:                      ; colour 17 for each raster band (GGRRRBBB, dark blues)
.repeat NBANDS, b
    .byte ((b / 12) << 6) | ((b / 8) << 3) | (1 + b / 6)
.endrep

; Background tiles, 4 bits a pixel. Text: colour 1. Patterns: colours 1 and 2.
tiles:
.repeat FONT_GLYPHS, g
    .repeat 8, r
        .byte .ident(.sprintf("F_%d_%d", g, r))
        .if g > T_SOLID
            .byte .ident(.sprintf("F_%d_%d", g, r)) ^ $FF
        .else
            .byte 0
        .endif
    .endrep
    .res 16, 0
.endrep
TILES_SIZE = FONT_GLYPHS * 32

; Sprite: our disc drawn twice as large (16x16), planes 0-3 of 16 words: colour 1 with a
; small colour 3 highlight.
.define DOUBLE(v) (((v) & 1) * 3 | ((v) & 2) * 6 | ((v) & 4) * 12 | ((v) & 8) * 24 | ((v) & 16) * 48 | ((v) & 32) * 96 | ((v) & 64) * 192 | ((v) & 128) * 384)
sprite:
.repeat 4, plane
    .repeat 16, r
        ballrow .set .ident(.sprintf("F_%d_%d", T_DISC, r / 2))
        .if plane = 0
            .word DOUBLE(ballrow)
        .elseif plane = 1
            .word DOUBLE((r / 2 = 1 || r / 2 = 2) * $30)
        .else
            .word 0
        .endif
    .endrep
.endrep

; Colours (9 bits: GGGRRRBBB). Background: 0 the title (white text), 1-3 bricks (grey
; mortar, a colour each). Sprites: 8 palettes, a ring in one hue (colour 3).
bg_colours:
    .word $0002, $016D, $0000, $0000, $0000, $0000, $0000, $0000
    .res 16, 0
    .word $0002, $00DB, $0028, $0000, $0000, $0000, $0000, $0000
    .res 16, 0
    .word $0002, $00DB, $0005, $0000, $0000, $0000, $0000, $0000
    .res 16, 0
    .word $0002, $00DB, $0140, $0000, $0000, $0000, $0000, $0000
    .res 16, 0
BG_COLOURS_SIZE = * - bg_colours
.macro BALL_PALETTE dark, bright
    .word 0, dark, 0, bright
    .res 24, 0
.endmacro
spr_colours:
    BALL_PALETTE $062, $0AB
    BALL_PALETTE $0A0, $0E9
    BALL_PALETTE $0D1, $11A
    BALL_PALETTE $0CB, $114
    BALL_PALETTE $04C, $095
    BALL_PALETTE $05C, $0A5
    BALL_PALETTE $0E2, $12B
    BALL_PALETTE $093, $0DC

; PSG waveforms, 32 steps of 5 bits: square, saw, triangle, narrow pulse.
waveforms:
.repeat 32, i
    .byte (i < 16) * 31
.endrep
.repeat 32, i
    .byte i
.endrep
.repeat 32, i
    .byte (i < 16) * (i * 2) + (i >= 16) * (62 - i * 2)
.endrep
.repeat 32, i
    .byte (i < 8) * 31
.endrep
; Melody: PSG periods (3.58 MHz / 32 / f), pentatonic
melody_lo: .lobytes 428,339,285,254,285,339,381,428,190,214,254,285,127,143,170,190
melody_hi: .hibytes 428,339,285,254,285,339,381,428,190,214,254,285,127,143,170,190
; DDA sample (5 bits): our own wave with a buzz
dda_wave:
.repeat 64, i
    .byte (i * 3 + (i & 4) * 4) & 31
.endrep

.segment "CODE"

reset:
    sei
    csh                         ; 7.16 MHz
    cld
    ldx #$FF
    txs
    lda #$FF
    tam #$01                    ; $0000: I/O
    lda #$F8
    tam #$02                    ; $2000: RAM
    stz $2000
    tii $2000, $2001, $1FFF     ; clear RAM
    lda #$07
    sta IRQ_DISABLE             ; no interrupts while setting up
    stz TIMER_CTRL
    lda VDC                     ; clear any pending VDC interrupt

    ; VDC: 256x224-ish display, 64x32 background map, SAT in VRAM at $7F00, copied each frame
    VDC_REG 5, $0000            ; CR: everything off for now
    VDC_REG 6, $0000
    VDC_REG 7, $0000
    VDC_REG 8, $0000
    VDC_REG 9, $0010            ; MWR: 64x32 map
    VDC_REG 10, $0202           ; HSR
    VDC_REG 11, $031F           ; HDR: 32 tiles
    VDC_REG 12, $0F02           ; VPR
    VDC_REG 13, $00EF           ; VDW: 240 lines
    VDC_REG 14, $0003           ; VCR
    VDC_REG 15, $0010           ; DCR: SAT DMA every vblank
    VDC_REG 19, SAT_VRAM        ; SATB
    stz VCE_CTRL                ; 5.37 MHz dot clock: 256 pixels

    ; Clear VRAM
    VDC_REG 0, $0000
    st0 #2
    ldy #128
@clr:
    ldx #0
:   st1 #0
    st2 #0
    dex
    bne :-
    dey
    bne @clr

    ; Tiles, sprite pattern
    VDC_REG 0, FONT_VRAM
    st0 #2
    tia tiles, VDC_LO, TILES_SIZE
    VDC_REG 0, SPR_VRAM
    st0 #2
    tia sprite, VDC_LO, 128

    ; Colours
    stz VCE_ADDR
    stz VCE_ADDR+1
    tia bg_colours, VCE_DATA, BG_COLOURS_SIZE
    lda #<256
    sta VCE_ADDR
    lda #>256
    sta VCE_ADDR+1
    tia spr_colours, VCE_DATA, 256

    jsr fill_map
    jsr sound_init
    jsr update_sprites
    jsr compute_bands

    VDC_REG 6, FIRST_RCR
    VDC_REG 5, CR_VALUE
    lda #1                      ; timer: (1 + 1) * 1024 cycles, about 3.5 kHz
    sta TIMER_RELOAD
    lda #1
    sta TIMER_CTRL
    lda #$01                    ; VDC and timer interrupts on, IRQ2 off
    sta IRQ_DISABLE
    cli

main:
    jsr update_sprites
    jsr compute_bands
    lda frame
    sta last
:   inc work                    ; spin on work until the next frame
    lda work
    asl a
    adc work
    sta work
    lda frame
    cmp last
    beq :-
    bra main

; Background map: the title on rows 1-2, a bar on row 3, then bricks and diagonals.
fill_map:
    VDC_REG 0, $0000
    st0 #2
    stz row
@row:
    stz col
@col:
    ldy col
    lda row
    cmp #1
    bne :+
    lda col
    cmp #32
    bcs @blank
    lda text1,y
    bra @text
:   cmp #2
    bne :+
    lda col
    cmp #32
    bcs @blank
    lda text2,y
    bra @text
:   cmp #4
    bcc @blank                  ; rows 0 and 3: blank
    lda #T_SOLID                ; the rest: palette 1's colour 1, which the raster bands shade
    ldx #$10
    bra @put
@blank:
    lda #0
@text:
    ldx #$00
@put:
    sta VDC_LO                  ; tile: FONT_VRAM / 16 + n, palette in the top nibble
    txa
    ora #>(FONT_VRAM / 16)
    sta VDC_HI
    inc col
    lda col
    cmp #64
    bne @col
    inc row
    lda row
    cmp #32
    bne @row
    rts

; 64 sprites: four lanes of 16 (the most the VDC shows on a line) that never overlap, so
; all show every frame: no flicker.
update_sprites:
    lda frame
    lsr a
    sta slow
    stz spr_i
@l: lda spr_i                   ; ptr = sat_buf + i * 8
    stz ptr+1
    asl a
    rol ptr+1
    asl a
    rol ptr+1
    asl a
    rol ptr+1
    clc
    adc #<sat_buf
    sta ptr
    lda ptr+1
    adc #>sat_buf
    sta ptr+1
    lda spr_i                   ; y: the lane's place and a gentle bob, + 64
    and #$30
    asl a
    clc
    adc slow
    tax
    lda sine_lane,x
    sta tmp
    lda spr_i
    lsr a
    lsr a
    lsr a
    lsr a
    tax
    lda lane_y,x
    clc
    adc tmp
    clc
    adc #64
    cly
    sta (ptr),y
    cla
    adc #0
    iny
    sta (ptr),y
    lda spr_i                   ; x: i * 16 + lane * 16 + frame / 2, + 32 (slow)
    asl a
    asl a
    asl a
    asl a
    sta tmp
    lda spr_i
    and #$30
    clc
    adc tmp
    adc slow
    tax
    lda sine_x,x
    clc
    adc #32
    iny
    sta (ptr),y
    cla
    adc #0
    iny
    sta (ptr),y
    lda #<(SPR_VRAM / 32)       ; pattern
    iny
    sta (ptr),y
    lda #>(SPR_VRAM / 32)
    iny
    sta (ptr),y
    lda spr_i                   ; palette 0-7, in front of the background, 16x16
    and #7
    ora #$80
    iny
    sta (ptr),y
    cla
    iny
    sta (ptr),y
    inc spr_i
    lda spr_i
    cmp #64
    bne @l
    rts

; Scroll and colour of each raster band for the coming frame.
compute_bands:
    lda frame
    asl a
    sta tmp
    ldx #0
@b: ldy tmp
    lda wave,y
    clc
    adc scroll
    sta band_lo,x
    lda scroll+1
    adc #0
    and #1
    sta band_hi,x
    lda band_grad,x             ; a calm night gradient, a shade a band
    sta band_col,x
    lda tmp
    clc
    adc #13
    sta tmp
    inx
    cpx #NBANDS
    bne @b
    rts

sound_init:
    lda #$FF
    sta PSG_MAIN
    stz PSG_LFOC
    ldx #5                      ; channels 1-5: waveforms; 5 also plays noise
@ch:
    stx PSG_CH
    stz PSG_CTRL                ; off, waveform index reset
    txa
    dec a
    and #3
    asl a
    asl a
    asl a
    asl a
    asl a                       ; waveform (channel - 1) & 3, 32 bytes each
    tay
    lda #32
    sta tmp
:   lda waveforms,y
    sta PSG_WAVE
    iny
    dec tmp
    bne :-
    lda #$FF
    sta PSG_PAN
    lda #$9C                    ; on, volume 28
    sta PSG_CTRL
    dex
    bne @ch
    lda #5
    sta PSG_CH
    lda #$80 | $10              ; noise on
    sta PSG_NOISE
    stz PSG_CH                  ; channel 0: DDA
    stz PSG_CTRL
    lda #$FF
    sta PSG_PAN
    lda #$DF                    ; on, DDA, volume 31
    sta PSG_CTRL
    rts

sound_frame:
    lda frame
    and #7
    bne @done
    lda frame
    lsr a
    lsr a
    lsr a
    and #15
    sta tmp
    ldx #1
@ch:
    stx PSG_CH
    txa
    asl a
    asl a
    clc
    adc tmp
    and #15
    tay
    lda melody_lo,y
    sta PSG_FLO
    lda melody_hi,y
    sta PSG_FHI
    inx
    cpx #5
    bne @ch
    lda #5
    sta PSG_CH
    lda tmp
    ora #$80
    sta PSG_NOISE
@done:
    rts

; VDC interrupt: vblank or a raster line.
vdc_irq:
    pha
    phx
    phy
    lda VDC                     ; status, acknowledges
    sta status
    and #$04
    beq @not_raster
    ldx band                    ; raster: this band's scroll and colour 0
    st0 #7
    lda band_lo,x
    sta VDC_LO
    lda band_hi,x
    sta VDC_HI
    lda #17                     ; mortar colour of palette 1
    sta VCE_ADDR
    stz VCE_ADDR+1
    lda band_col,x
    sta VCE_DATA
    stz VCE_DATA+1
    inx
    stx band
    cpx #NBANDS
    bcs @not_raster
    txa                         ; next raster line: 8 on
    asl a
    asl a
    asl a
    clc
    adc #<FIRST_RCR
    st0 #6
    sta VDC_LO
    cla
    adc #>FIRST_RCR
    sta VDC_HI
@not_raster:
    lda status
    and #$20
    beq @out
    ; vblank: SAT to VRAM, scroll for the title, first raster line, sound
    VDC_REG 0, SAT_VRAM
    st0 #2
    tia sat_buf, VDC_LO, 512
    VDC_REG 7, $0000
    VDC_REG 8, $0000
    VDC_REG 6, FIRST_RCR
    stz band
    inc scroll
    bne :+
    inc scroll+1
:   jsr sound_frame
    inc frame
@out:
    ply
    plx
    pla
    rti

; Timer: the next DDA sample on channel 0.
timer_irq:
    pha
    phx
    sta IRQ_ACK
    stz PSG_CH
    ldx dda
    lda dda_wave,x
    sta PSG_WAVE
    inx
    txa
    and #63
    sta dda
    plx
    pla
    rti

irq2:
nmi:
    rti

.segment "VECTORS"
    .word irq2                  ; IRQ2 / BRK
    .word vdc_irq               ; IRQ1: VDC
    .word timer_irq             ; timer
    .word nmi
    .word reset
