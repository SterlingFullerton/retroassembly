; RetroAssembly SNES / Super Famicom stress test. See ../README.md.
;
; Every frame:
; - lines 0-31: mode 1, the title on BG3 over BG2, whose scroll HDMA changes every line;
; - lines 32-223: mode 7, a rotating floor in perspective: HDMA writes all four matrix
;   registers on every line (indirect HDMA), from tables the CPU works out every frame
;   with the hardware multiplier, plus a colour-math fog gradient (COLDATA every line);
; - HDMA also switches the BG mode and the main screen layers at line 32: 8 channels;
; - 128 16x16 sprites in 8 lanes of 16 (32 of the 34 sprite tiles a line allows), steady:
;   no flicker;
; - the SPC700 runs our own program: 8 voices (one noise) with echo, pitches changed
;   125 times a second, and multiply/divide work in between;
; - the CPU never idles.

.p816
.smart

.segment "HEADER"               ; $FFC0, before the character map below
    .byte "RETROASSEMBLY STRESS "   ; 21 bytes
    .byte $20                   ; LoROM, slow ROM
    .byte $00                   ; ROM only
    .byte $07                   ; 128 KB
    .byte $00                   ; no SRAM
    .byte $01                   ; North America
    .byte $00                   ; developer
    .byte $00                   ; version
    .word $FFFF, $0000          ; checksum complement, checksum (checksum.py)

.include "font.s"
.include "text-and-sine.s"
.include "spc700.s"

INIDISP  = $2100
OBSEL    = $2101
OAMADDL  = $2102
OAMADDH  = $2103
BGMODE   = $2105
BG1SC    = $2107
BG2SC    = $2108
BG3SC    = $2109
BG12NBA  = $210B
BG34NBA  = $210C
BG1HOFS  = $210D
BG1VOFS  = $210E
BG2HOFS  = $210F
BG2VOFS  = $2110
BG3HOFS  = $2111
BG3VOFS  = $2112
VMAIN    = $2115
VMADDL   = $2116
VMDATAL  = $2118
VMDATAH  = $2119
M7SEL    = $211A
M7A      = $211B
M7B      = $211C
M7C      = $211D
M7D      = $211E
M7X      = $211F
M7Y      = $2120
CGADD    = $2121
TM       = $212C
CGWSEL   = $2130
CGADSUB  = $2131
COLDATA  = $2132
APUIO0   = $2140
APUIO1   = $2141
APUIO2   = $2142
NMITIMEN = $4200
WRMPYA   = $4202
WRMPYB   = $4203
MDMAEN   = $420B
HDMAEN   = $420C
RDNMI    = $4210
RDMPYL   = $4216
RDMPYH   = $4217

M7_LINES = 192                  ; lines 32-223
SPC_BASE = $0200                ; where the sound program goes in the SPC700's RAM

.segment "ZEROPAGE"
frame:   .res 2
last:    .res 1
ready:   .res 1                 ; main has finished the back buffers
back:    .res 1                 ; 0 or 1: which buffer set main writes
spr_i:   .res 1
lane:    .res 2
tmp16:   .res 2
mask:    .res 2                 ; 0 or $FFFF: sign of the factor
pP:      .res 2                 ; back buffer pointers
pQ:      .res 2
pN:      .res 2
cam_x:   .res 2
cam_y:   .res 2
work:    .res 2
angle:   .res 1
slow:    .res 1

.segment "BSS"
oam_buf: .res 544
bufP0:   .res M7_LINES * 2      ; A and D: s cos
bufQ0:   .res M7_LINES * 2      ; B: s sin
bufN0:   .res M7_LINES * 2      ; C: -s sin
bufP1:   .res M7_LINES * 2
bufQ1:   .res M7_LINES * 2
bufN1:   .res M7_LINES * 2
bg2wave: .res 1 + 64 + 1        ; HDMA table: BG2HOFS on each of lines 0-31

.segment "RODATA"
sine_x:   SINE_TABLE 112, 120
sine_lane: SINE_TABLE 3, 3
lane_y:    .byte 36, 58, 80, 102, 124, 146, 168, 190
abs_sine: ABS_SINE_TABLE 255
wave:     SINE_TABLE 24, 0

; Perspective: the scale of each mode 7 line, 8.8 fixed point, large far away (top).
scale:
.repeat M7_LINES, j
    .word 256 * 40 / (j + 20)
.endrep
identity: .word $0100

; Indirect HDMA tables for the matrix: 32 lines of one value, then 192 lines of the buffer.
.macro M7_INDIRECT buf
    .byte 32
    .word identity
    .byte $80 | 96
    .word buf
    .byte $80 | 96
    .word buf + 192
    .byte 0
.endmacro
ind_P0: M7_INDIRECT bufP0
ind_Q0: M7_INDIRECT bufQ0
ind_N0: M7_INDIRECT bufN0
ind_P1: M7_INDIRECT bufP1
ind_Q1: M7_INDIRECT bufQ1
ind_N1: M7_INDIRECT bufN1

hdma_bgmode: .byte 32, $09, 1, $07, 0       ; mode 1 (BG3 on top), then mode 7
hdma_tm:     .byte 32, $16, 1, $11, 0       ; BG2 + BG3 + sprites, then BG1 + sprites
hdma_fog:                                   ; COLDATA: white fog fading out from the horizon
    .byte 32, $E0
    .byte $80 | 96
.repeat 96, j
    .byte $E0 | (10 - j / 10)
.endrep
    .byte $80 | 96
.repeat 96, j
    .byte $E0
.endrep
    .byte 0

text1: CENTERED 32, "RETROASSEMBLY SNES"
text2: CENTERED 32, "STRESS TEST"

; BG3 font, 2 bits a pixel: colour 1.
font2bpp:
.repeat FONT_GLYPHS, g
    .repeat 8, r
        .byte .ident(.sprintf("F_%d_%d", g, r)), 0
    .endrep
.endrep
FONT2BPP_SIZE = FONT_GLYPHS * 16

; BG2 tiles, 4 bits a pixel: 0 blank, 1 brick, 2 diagonal (colours 1-3, palette 2).
.macro TILE4 g
    .repeat 8, r
        .byte .ident(.sprintf("F_%d_%d", g, r)), .ident(.sprintf("F_%d_%d", g, r)) ^ $FF
    .endrep
    .repeat 8, r
        .byte 0, 0
    .endrep
.endmacro
bg2tiles:
    .res 32, 0
    TILE4 T_BRICK
    TILE4 T_DIAG
BG2TILES_SIZE = 96

.define DBL4(n) ((((n) & 8) * 24) | (((n) & 4) * 12) | (((n) & 2) * 6) | (((n) & 1) * 3))
; Sprite: a 16x16 disc (our 8x8 disc drawn twice as large) in colour 1, with a small
; colour 3 highlight. Tiles 0 and 1 are its top half, 16 and 17 its bottom half.
.macro DISC_TILE qx, qy
    .repeat 8, r
        src .set .ident(.sprintf("F_%d_%d", T_DISC, (qy) * 4 + r / 2))
        hl .set ((((qy) * 4 + r / 2) = 1) || (((qy) * 4 + r / 2) = 2)) * $30
        .byte DBL4((src >> (4 - (qx) * 4)) & 15), DBL4((hl >> (4 - (qx) * 4)) & 15)
    .endrep
    .res 16, 0
.endmacro
ball:
    DISC_TILE 0, 0
    DISC_TILE 1, 0
ball_bottom:
    DISC_TILE 0, 1
    DISC_TILE 1, 1

; Colours (BGR555), calm and close in brightness: 0 night blue, 1 soft grey text,
; 8-12 the floor (two neighbouring teals, edges barely lighter), 33-34 BG2 (dark blues),
; 128-255 sprite palettes: a muted hue each (colour 1 darker, 3 its highlight).
palette:
    .word $1400, $4E73
    .res (8 - 2) * 2, 0
    .word $2903, $3144, $2903, $3144, $3565
    .res (33 - 13) * 2, 0
    .word $1460, $1881
    .res (128 - 35) * 2, 0
.macro BALL_PALETTE hue
    .word 0, ((hue) >> 1) & $3DEF, 0, hue, 0, 0, 0, 0
    .res 16, 0
.endmacro
    BALL_PALETTE $20CE
    BALL_PALETTE $114E
    BALL_PALETTE $1588
    BALL_PALETTE $3185
    BALL_PALETTE $3D06
    BALL_PALETTE $38CA
    BALL_PALETTE $258D
    BALL_PALETTE $3149

; ---- SPC700 sound program, uploaded to SPC_BASE ----
.define SPC(label) (SPC_BASE + (label) - spc_blob)
SPC_STEP = $00                  ; SPC direct page
SPC_WORK = $01
spc_blob:
    MOV_X_IMM 0
spc_init:                       ; DSP registers from the table
    MOV_A_ABSX SPC(dsp_table)
    MOV_DP_A $F2
    INC_X
    MOV_A_ABSX SPC(dsp_table)
    MOV_DP_A $F3
    INC_X
    CMP_X_IMM DSP_TABLE_LEN
    BNE_ spc_init
    MOV_DP_IMM $FA, 64          ; timer 0: 8 kHz / 64 = 125 Hz
    MOV_DP_IMM $F1, $01
spc_main:
    MOV_A_DP $FD                ; timer 0 ticks since the last read
    BEQ_ spc_busy
    INC_DP SPC_STEP
    MOV_Y_IMM 0                 ; Y = voice * 16
spc_voice:
    MOV_A_Y
    OR_A_IMM $02                ; pitch, low byte
    MOV_DP_A $F2
    MOV_A_DP SPC_STEP
    ASL_A
    ASL_A
    ASL_A
    ASL_A
    MOV_DP_A $F3
    MOV_A_Y
    OR_A_IMM $03                ; pitch, high byte: (step + voice) & 15 + 4
    MOV_DP_A $F2
    MOV_A_Y
    LSR_A
    LSR_A
    LSR_A
    LSR_A
    CLRC
    ADC_A_DP SPC_STEP
    AND_A_IMM $0F
    CLRC
    ADC_A_IMM $04
    MOV_DP_A $F3
    MOV_A_Y
    CLRC
    ADC_A_IMM $10
    MOV_Y_A
    CMP_Y_IMM $80
    BNE_ spc_voice
    MOV_A_DP SPC_STEP
    AND_A_IMM $1F
    BNE_ spc_main
    MOV_DP_IMM $F2, $4C         ; every 32 steps: key on all voices again
    MOV_DP_IMM $F3, $FF
    BRA_ spc_main
spc_busy:                       ; between ticks: multiply and divide
    MOV_Y_DP SPC_WORK
    MOV_A_IMM $93
    MUL_YA
    MOV_X_IMM $0B
    DIV_YA_X
    ADC_A_IMM $35
    MOV_DP_A SPC_WORK
    BRA_ spc_main
dsp_table:
    .byte $6C, $60              ; FLG: mute, no echo writes while setting up
    .byte $5D, >SPC(spc_dir)    ; DIR
    .byte $6D, $D0              ; ESA: echo buffer at $D000
    .byte $7D, $04              ; EDL: 64 ms (8 KB)
    .byte $0D, $50              ; EFB
    .byte $0F, $7F, $1F, $00, $2F, $00, $3F, $00, $4F, $00, $5F, $00, $6F, $00, $7F, $00
    .byte $2D, $00              ; PMON
    .byte $3D, $80              ; NON: voice 7 plays noise
    .byte $4D, $FF              ; EON: all voices echo
    .byte $5C, $00              ; KOF
.repeat 8, v
    .byte v * 16 + 0, $30 + v * 4         ; volume left
    .byte v * 16 + 1, $4C - v * 4         ; volume right
    .byte v * 16 + 2, $00
    .byte v * 16 + 3, $08
    .byte v * 16 + 4, v & 1               ; source: square or saw
    .byte v * 16 + 5, $FE                 ; ADSR on, attack 14, decay 7
    .byte v * 16 + 6, $E8                 ; sustain level 7, rate 8
    .byte v * 16 + 7, $7F
.endrep
    .byte $0C, $60, $1C, $60    ; main volume
    .byte $2C, $28, $3C, $28    ; echo volume
    .byte $6C, $1A              ; FLG: sound on, echo writes on, noise clock 26
    .byte $4C, $FF              ; KON: all voices
DSP_TABLE_LEN = * - dsp_table
    .res $200 - (* - spc_blob), 0
spc_dir:                        ; $0400: start, loop of each source
    .word SPC(brr_square), SPC(brr_square)
    .word SPC(brr_saw), SPC(brr_saw)
    .res $100 - (* - spc_dir), 0
brr_square:                     ; our own samples, 32 samples a cycle, looped
    .byte $B0, $77, $77, $77, $77, $77, $77, $77, $77
    .byte $B3, $99, $99, $99, $99, $99, $99, $99, $99
brr_saw:
    .byte $B0, $89, $AB, $CD, $EF, $01, $23, $45, $67
    .byte $B3, $89, $AB, $CD, $EF, $01, $23, $45, $67
SPC_SIZE = * - spc_blob

.segment "CODE"

.macro DMA_TO_VRAM src, vaddr, len
    ldx #vaddr
    stx VMADDL
    lda #$01                    ; two registers, $2118/$2119
    sta $4300
    lda #<VMDATAL
    sta $4301
    ldx #.loword(src)
    stx $4302
    lda #^src
    sta $4304
    ldx #len
    stx $4305
    lda #$01
    sta MDMAEN
.endmacro

reset:
    sei
    clc
    xce                         ; native mode
    rep #$38                    ; 16-bit A, X, Y; binary
    .a16
    .i16
    ldx #$1FFF
    txs
    lda #$0000
    tcd
    sep #$20
    .a8
    pha
    plb                         ; data bank 0
    lda #$8F                    ; forced blank
    sta INIDISP
    stz NMITIMEN
    stz HDMAEN
    stz MDMAEN

    ; Registers $2101-$2133 to their usual start values
    stz OBSEL
    stz OAMADDL
    stz OAMADDH
    ldx #$2105
:   stz $00,x                   ; $2105-$210C
    inx
    cpx #$210D
    bne :-
:   stz $00,x                   ; $210D-$2114: scroll registers, twice each
    stz $00,x
    inx
    cpx #$2115
    bne :-
    lda #$80
    sta VMAIN
    stz VMADDL
    stz VMADDL+1
    stz M7SEL
    stz M7A
    lda #$01
    sta M7A
    stz M7B
    stz M7B
    stz M7C
    stz M7C
    stz M7D
    sta M7D
    stz M7X
    stz M7X
    stz M7Y
    stz M7Y
    stz CGADD
    ldx #$2123
:   stz $00,x                   ; $2123-$2133: windows, layers, colour math
    inx
    cpx #$2134
    bne :-
    lda #$30
    sta CGWSEL
    lda #$E0
    sta COLDATA
    lda #$FF
    sta $4201
    ldx #$4202
:   stz $00,x                   ; $4202-$420D
    inx
    cpx #$420E
    bne :-

    ; Clear all of VRAM (a fixed zero word), then fill it
    ldx #$0000
    stx VMADDL
    lda #$09                    ; two registers, fixed source
    sta $4300
    lda #<VMDATAL
    sta $4301
    ldx #.loword(zero)
    stx $4302
    lda #^zero
    sta $4304
    ldx #$0000                  ; 64 KB
    stx $4305
    lda #$01
    sta MDMAEN

    jsr make_mode7
    DMA_TO_VRAM bg2tiles, $4000, BG2TILES_SIZE
    DMA_TO_VRAM font2bpp, $7000, FONT2BPP_SIZE
    DMA_TO_VRAM ball, $6000, 64
    DMA_TO_VRAM ball_bottom, $6100, 64   ; tiles 16, 17: the lower half
    jsr make_maps

    stz CGADD                   ; palette: 256 colours
    lda #$02
    sta $4300
    lda #$22
    sta $4301
    ldx #.loword(palette)
    stx $4302
    lda #^palette
    sta $4304
    ldx #512
    stx $4305
    lda #$01
    sta MDMAEN

    ; Layers
    lda #$09
    sta BGMODE
    lda #$50                    ; BG2 map at $5000, 32x32
    sta BG2SC
    lda #$54                    ; BG3 map at $5400
    sta BG3SC
    lda #$40                    ; BG2 tiles at $4000 (BG1 is mode 7)
    sta BG12NBA
    lda #$07                    ; BG3 tiles at $7000
    sta BG34NBA
    lda #$03                    ; sprites 8x8 / 16x16, tiles at $6000
    sta OBSEL
    stz M7SEL
    lda #$16
    sta TM
    stz CGWSEL
    lda #$21                    ; add the fixed colour to BG1 and the backdrop
    sta CGADSUB

    ; Sprites: all large, on screen
    ldx #0
:   lda #$AA
    sta oam_buf+512,x
    inx
    cpx #32
    bne :-

    jsr spc_upload
    jsr setup_hdma
    rep #$20
    lda #0
    sta frame
    sta cam_x
    sta cam_y
    sep #$20
    stz back
    stz ready
    jsr update_sprites
    jsr make_m7_tables
    lda RDNMI
    lda #$81                    ; NMI and auto joypad read
    sta NMITIMEN

main:
    jsr busy                    ; until the NMI has taken the last buffers
    jsr update_sprites
    jsr make_m7_tables
    jmp main

; Spins on the multiplier until the NMI has swapped in the tables main made last.
busy:
    .a8
    .i16
    lda ready
    beq @done
    lda frame
    sta last
@l: lda work
    sta WRMPYA
    lda frame
    sta WRMPYB
    inc work
    lda RDMPYL
    eor work+1
    sta work+1
    lda frame
    cmp last
    beq @l
    lda ready
    bne @l
@done:
    rts

zero: .word 0

; Mode 7: map of 128x128 tiles (low bytes), checks of tiles 0-3; four 8x8 tiles of 8-bit
; pixels (high bytes): colour 8 + tile, edged in colour 12.
make_mode7:
    .a8
    .i16
    stz VMAIN                   ; increment after the low byte
    ldx #0
    stx VMADDL
    ldy #0
@map:
    rep #$20
    tya
    and #$007F                  ; x
    lsr a
    lsr a
    lsr a
    sta tmp16
    tya
    xba                         ; y = index >> 7
    asl a
    and #$00FF
    lsr a
    lsr a
    lsr a
    eor tmp16
    and #$0003
    sep #$20
    sta VMDATAL
    iny
    cpy #16384
    bne @map
    lda #$80                    ; increment after the high byte
    sta VMAIN
    ldx #0
    stx VMADDL
    ldy #0
@chr:
    rep #$20
    tya
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    clc
    adc #8                      ; colour 8 + tile
    sta tmp16
    tya
    and #$0007
    beq @edge                   ; left column
    tya
    and #$0038
    beq @edge                   ; top row
    lda tmp16
    bra @put
@edge:
    lda #12
@put:
    sep #$20
    sta VMDATAH
    iny
    cpy #256
    bne @chr
    rts

; BG2 map: bricks and diagonals; BG3 map: the title on rows 1 and 2, high priority.
make_maps:
    .a8
    .i16
    ldx #$5000
    stx VMADDL
    ldy #0
@bg2:
    rep #$20
    tya
    and #$001F
    sta tmp16
    tya
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    eor tmp16
    and #$0004
    lsr a
    lsr a
    inc a                       ; tile 1 or 2
    ora #$0800                  ; palette 2
    sta VMDATAL
    sep #$20
    iny
    cpy #1024
    bne @bg2
    ldx #$5400 + 32
    stx VMADDL
    ldx #0
@t: rep #$20
    lda text1,x
    and #$00FF
    ora #$2000                  ; priority
    sta VMDATAL
    sep #$20
    inx
    cpx #64                     ; text1 and text2 follow each other
    bne @t
    rts

; HDMA: 8 channels, see the top of the file.
.macro HDMA_CH ch, mode, reg, table
    lda #mode
    sta $4300 + ch * 16
    lda #<reg
    sta $4301 + ch * 16
    ldx #.loword(table)
    stx $4302 + ch * 16
    lda #^table
    sta $4304 + ch * 16
    stz $4307 + ch * 16         ; indirect data bank 0
.endmacro
setup_hdma:
    .a8
    .i16
    HDMA_CH 0, $00, BGMODE, hdma_bgmode
    HDMA_CH 1, $42, M7A, ind_P0
    HDMA_CH 2, $42, M7B, ind_Q0
    HDMA_CH 3, $42, M7C, ind_N0
    HDMA_CH 4, $42, M7D, ind_P0
    HDMA_CH 5, $00, COLDATA, hdma_fog
    HDMA_CH 6, $00, TM, hdma_tm
    HDMA_CH 7, $02, BG2HOFS, bg2wave
    lda #$80 | 32
    sta bg2wave
    stz bg2wave + 65
    rts

; 128 sprites, rows of 16 at 8 heights that cross each other.
update_sprites:
    .a8
    .i16
    rep #$20
    lda #0
    sep #$20                    ; B = 0, so TAY takes just A
    lda frame                   ; half speed
    lsr a
    sta slow
    ldx #0
    stz spr_i
@l: lda spr_i                   ; x: 16 phases a row, each row shifted
    lsr a
    lsr a
    lsr a
    lsr a
    sta tmp16
    asl a
    asl a
    adc tmp16                   ; row * 5
    sta tmp16
    lda spr_i
    asl a
    asl a
    asl a
    asl a
    clc
    adc tmp16
    adc slow
    tay
    lda sine_x,y
    sta oam_buf,x
    lda spr_i                   ; y: 8 lanes of 16 that never overlap, each bobbing gently
    and #$F0
    lsr a
    lsr a
    lsr a
    lsr a
    sta lane
    stz lane+1                  ; (Y is 16-bit)
    asl a
    asl a
    asl a
    asl a
    asl a                       ; lane * 32: its phase
    adc slow
    tay
    lda sine_lane,y
    ldy lane
    clc
    adc lane_y,y
    sta oam_buf+1,x
    stz oam_buf+2,x
    lda spr_i
    and #7
    asl a
    ora #$30                    ; priority 3, palette 0-7
    sta oam_buf+3,x
    inx
    inx
    inx
    inx
    inc spr_i
    bpl @l                      ; 128 sprites
    rts

; The four mode 7 matrix values of every line for the next frame, into the back buffers:
; A = D = s cos t, B = s sin t, C = -B, s from the scale table, t the frame.
make_m7_tables:
    .a8
    .i16
    ldx #.loword(bufP0)
    ldy #.loword(bufQ0)
    lda back
    beq :+
    ldx #.loword(bufP1)
    ldy #.loword(bufQ1)
:   stx pP
    sty pQ
    rep #$20
    tya
    clc
    adc #M7_LINES * 2           ; N follows Q
    sta pN
    lda #0
    sep #$20
    ; cos t = sin(t + 64); t = frame / 4: a slow turn
    lda frame
    lsr a
    lsr a
    sta angle
    clc
    adc #64
    jsr set_factor
    ldx #0
@cos:
    jsr product
    .a16
    txy
    sta (pP),y
    sep #$20
    inx
    inx
    cpx #M7_LINES * 2
    bne @cos
    lda angle
    jsr set_factor
    ldx #0
@sin:
    jsr product
    .a16
    txy
    sta (pQ),y
    eor #$FFFF
    inc a
    sta (pN),y
    sep #$20
    inx
    inx
    cpx #M7_LINES * 2
    bne @sin
    lda #1
    sta ready
    rts

; A (8-bit) = angle: multiplier A = |255 sin|, mask = its sign.
set_factor:
    .a8
    .i16
    rep #$20
    and #$00FF
    tay
    sep #$20
    lda abs_sine,y
    sta WRMPYA
    rep #$20
    lda #0
    cpy #128
    bcc :+
    lda #$FFFF
:   sta mask
    sep #$20
    rts

; A (16-bit on return) = scale[X] * factor / 256, signed by mask.
product:
    .a8
    .i16
    lda scale,x
    sta WRMPYB
    nop                         ; the product takes 8 cycles
    nop
    nop
    nop
    lda RDMPYH
    sta tmp16
    stz tmp16+1
    lda scale+1,x
    sta WRMPYB
    nop
    nop
    nop
    nop
    rep #$20
    lda RDMPYL
    xba                         ; high product << 8
    and #$FF00
    clc
    adc tmp16
    eor mask
    sec
    sbc mask
    rts

; Loads the sound program into the SPC700 through its boot ROM's protocol, then starts it.
spc_upload:
    .a8
    .i16
    ldx #$BBAA
:   cpx APUIO0
    bne :-
    ldx #SPC_BASE
    stx APUIO2
    lda #$01
    sta APUIO1
    lda #$CC
    sta APUIO0
:   cmp APUIO0
    bne :-
    ldx #0
@byte:
    lda spc_blob,x
    sta APUIO1
    txa
    sta APUIO0
:   cmp APUIO0
    bne :-
    inx
    cpx #SPC_SIZE
    bne @byte
    ldy #SPC_BASE
    sty APUIO2
    stz APUIO1
    txa
    inc a
    bne :+
    inc a
:   sta APUIO0
:   cmp APUIO0
    bne :-
    rts

nmi:
    .a8
    .i16
    rep #$30
    pha
    phx
    phy
    sep #$20
    lda RDNMI
    stz OAMADDL                 ; sprites
    stz OAMADDH
    lda #$00
    sta $4300
    lda #$04
    sta $4301
    ldx #.loword(oam_buf)
    stx $4302
    lda #^oam_buf
    sta $4304
    ldx #544
    stx $4305
    lda #$01
    sta MDMAEN
    HDMA_CH 0, $00, BGMODE, hdma_bgmode     ; channel 0 back to HDMA for the next frame
    stz OAMADDL                 ; fixed priority: the same sprites every frame
    stz OAMADDH

    lda ready                   ; swap in the matrix tables main finished
    beq @noswap
    lda back
    bne @set1
    ldx #.loword(ind_P0)
    stx $4312
    stx $4342
    ldx #.loword(ind_Q0)
    stx $4322
    ldx #.loword(ind_N0)
    stx $4332
    bra @swapped
@set1:
    ldx #.loword(ind_P1)
    stx $4312
    stx $4342
    ldx #.loword(ind_Q1)
    stx $4322
    ldx #.loword(ind_N1)
    stx $4332
@swapped:
    lda back
    eor #1
    sta back
    stz ready
@noswap:

    rep #$20                    ; the floor drifts slowly (a texel every 4 frames)
    lda frame
    lsr a
    lsr a
    sta cam_x
    sta cam_y
    sep #$20
    lda cam_x
    sta M7X
    lda cam_x+1
    sta M7X
    lda cam_y
    sta M7Y
    lda cam_y+1
    sta M7Y
    rep #$20
    lda cam_x
    sec
    sbc #128
    sep #$20
    sta BG1HOFS
    xba
    sta BG1HOFS
    rep #$20
    lda cam_y
    sec
    sbc #112
    sep #$20
    sta BG1VOFS
    xba
    sta BG1VOFS
    stz BG3HOFS
    stz BG3HOFS
    stz BG3VOFS
    stz BG3VOFS
    stz BG2VOFS
    stz BG2VOFS
    lda #$09                    ; top of the frame, until HDMA takes over
    sta BGMODE
    lda #$16
    sta TM

    ldx #0                      ; BG2 wave for lines 0-31
    lda frame
    sta tmp16
@wave:
    rep #$20
    lda tmp16
    and #$00FF
    tay
    sep #$20
    lda wave,y
    clc
    adc frame
    sta bg2wave+1,x
    stz bg2wave+2,x
    lda tmp16
    clc
    adc #8
    sta tmp16
    inx
    inx
    cpx #64
    bne @wave

    lda #$FF
    sta HDMAEN
    lda #$0F                    ; display on, full brightness
    sta INIDISP
    rep #$20
    inc frame
    rep #$30
    ply
    plx
    pla
    rti

irq:
    rti

.segment "VECTORS"
    .word 0, 0                  ; $FFE0
    .word irq                   ; COP
    .word irq                   ; BRK
    .word irq                   ; ABORT
    .word nmi                   ; NMI
    .word 0
    .word irq                   ; IRQ
    .word 0, 0                  ; $FFF0
    .word irq                   ; COP (emulation)
    .word 0
    .word irq                   ; ABORT (emulation)
    .word nmi                   ; NMI (emulation)
    .word reset                 ; RESET
    .word irq                   ; IRQ/BRK (emulation)
