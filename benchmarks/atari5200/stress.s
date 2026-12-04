; RetroAssembly Atari 5200 stress test. See ../README.md.
;
; A "diagnostic" cartridge ($BFFD = $FF): the BIOS jumps straight to it, without its
; title screen, and leaves all set-up to it. Only display list interrupts are used; the
; one after the last line does the frame's work.
;
; Every frame:
; - the title in ANTIC mode 2 (40 columns), then 20 lines of mode 4 (multicolour
;   characters), each with its own memory scan address and fine scroll (a wave);
; - a display list interrupt on every one of those lines: fine scroll, brick colour, and
;   the positions and colours of all four players and four missiles, so they repeat
;   down the screen: 80 players and 80 missiles a frame;
; - all four POKEY channels play;
; - the CPU never idles.

.include "font.s"
.include "text-and-sine.s"

HPOSP0 = $C000
HPOSM0 = $C004
SIZEP0 = $C008
SIZEM  = $C00C
COLPM0 = $C012
COLPF0 = $C016
COLPF1 = $C017
COLPF2 = $C018
COLPF3 = $C019
COLBK  = $C01A
PRIOR  = $C01B
GRACTL = $C01D
DMACTL = $D400
CHACTL = $D401
DLISTL = $D402
HSCROL = $D404
VSCROL = $D405
PMBASE = $D407
CHBASE = $D409
WSYNC  = $D40A
NMIEN  = $D40E
AUDF1  = $E800
AUDC1  = $E801
AUDCTL = $E808
SKCTL  = $E80F
IRQEN  = $E80E

VDSLST = $0206                  ; BIOS RAM vector: display list interrupt

LINES  = 20                     ; mode 4 lines (8 scanlines each)
PM     = $2000                  ; player/missile memory, single-line resolution
PM_TOP = 49                     ; first scanline of the mode 4 lines
T_BRICK4 = 64                   ; mode 4 brick character

.segment "ZEROPAGE"
frame:  .res 1
last:   .res 1
dli_n:  .res 1
ptr:    .res 2
tmp:    .res 1
work:   .res 2
slow:   .res 1

.segment "BSS"
row_buf: .res 256               ; mode 4 characters (page aligned)
dlist:   .res 128
hs_tab:  .res LINES + 1
col_tab: .res LINES + 1
px0:     .res LINES + 1
px1:     .res LINES + 1
px2:     .res LINES + 1
px3:     .res LINES + 1
pcol:    .res LINES + 1

.segment "RODATA"
sine_x: SINE_TABLE 72, 128
wave:   SINE_TABLE 12, 12
line_col:                       ; dusk: deep blue at the top to a dim violet low down
.repeat LINES + 1, i
    .byte ($90 - (i / 7) * $10) | (2 + (i / 5) * 2)
.endrep
line_pcol:                      ; muted gold players, a little lighter lower down
.repeat LINES + 1, i
    .byte $26 + (i / 7) * 2
.endrep
notes:  .byte 121, 96, 81, 72, 81, 96, 108, 121, 53, 60, 72, 81, 40, 45, 53, 60
ball:   .byte $00, $3C, $7E, $7E, $7E, $7E, $3C, $00   ; a disc

.segment "FONT"
font:                           ; $B000: our glyphs for mode 2, a brick for mode 4
.repeat FONT_GLYPHS, g
    .repeat 8, r
        .byte .ident(.sprintf("F_%d_%d", g, r))
    .endrep
.endrep
    .res (T_BRICK4 - FONT_GLYPHS) * 8, 0
    ; 4 pixels a byte, 2 bits each, all 10: a solid character in COLPF1, which the DLIs
    ; set line by line
    .byte $AA, $AA, $AA, $AA, $AA, $AA, $AA, $AA
    .res 1024 - (T_BRICK4 + 1) * 8, 0
title:                          ; $B400
    CENTERED 40, "RETROASSEMBLY ATARI 5200"
    CENTERED 40, "STRESS TEST"

.segment "CARTHDR"
    .res 20, 0                  ; name (not shown: diagnostic cartridge)
    .byte $FF                   ; year
    .byte $FF                   ; $FF: diagnostic, start at once
    .word start

.segment "CODE"
start:
    sei
    cld
    ldx #$FF
    txs
    inx
    lda #0
:   sta $C000,x                 ; GTIA, ANTIC, POKEY registers to 0
    sta $D400,x
    sta $E800,x
    sta $00,x                   ; zero page
    inx
    bne :-
    lda #$01                    ; clear RAM $0100-$3FFF (zero page is done)
    sta ptr+1
    ldy #0
    sty ptr
    tya
:   sta (ptr),y
    iny
    bne :-
    inc ptr+1
    ldx ptr+1
    cpx #$40
    bne :-

    ; Our display list interrupt. The frame's own work runs in the DLI after the last
    ; line, not in a vertical blank interrupt, so nothing depends on the BIOS's VBI path.
    lda #<dli
    sta VDSLST
    lda #>dli
    sta VDSLST+1

    jsr build_display
    jsr build_pm
    jsr sound_init
    jsr compute

    lda #>font
    sta CHBASE
    lda #>PM
    sta PMBASE
    lda #$03                    ; players and missiles
    sta GRACTL
    lda #$01                    ; players in front
    sta PRIOR
    lda #<dlist
    sta DLISTL
    lda #>dlist
    sta DLISTL+1
    lda #$3E                    ; normal playfield, players, missiles, single line, DL
    sta DMACTL
    lda #$80                    ; DLI only
    sta NMIEN

main:
    jsr compute
    lda frame
    sta last
:   lda work                    ; spin on arithmetic until the next frame
    asl a
    rol work+1
    adc #$3B
    sta work
    lda frame
    cmp last
    beq :-
    jmp main

; Display list: 24 blank lines, the title (2 lines of mode 2), then 20 lines of mode 4,
; each with DLI, its own memory scan address and horizontal fine scroll.
build_display:
    ldx #0
:   lda dl_head,x
    sta dlist,x
    inx
    cpx #DL_HEAD_LEN
    bne :-
    ldy #LINES
:   lda #$D4                    ; DLI + LMS + HSCROL + mode 4
    sta dlist,x
    lda #<row_buf
    sta dlist+1,x
    lda #>row_buf
    sta dlist+2,x
    inx
    inx
    inx
    dey
    bne :-
    lda #$41                    ; jump and wait for vblank
    sta dlist,x
    lda #<dlist
    sta dlist+1,x
    lda #>dlist
    sta dlist+2,x
    ldx #0                      ; the row of bricks
    lda #T_BRICK4
:   sta row_buf,x
    inx
    bne :-
    rts

dl_head:
    .byte $70, $70, $70
    .byte $42, <title, >title
    .byte $02                   ; second title line
    .byte $80                   ; one blank line with a DLI: sets up the first mode 4 line
                                ; in good time (the title line's DMA leaves the CPU little)
DL_HEAD_LEN = * - dl_head
DL_LMS = dlist + DL_HEAD_LEN + 1   ; low byte of each mode 4 line's address, 3 apart

; Players: a ring every 8 lines over the mode 4 area, so one per line of bricks; missiles:
; short bars.
build_pm:
    ldx #PM_TOP
:   txa
    sec
    sbc #PM_TOP
    and #7
    tay
    lda ball,y
    sta PM + $400,x
    sta PM + $500,x
    sta PM + $600,x
    sta PM + $700,x
    cpy #3
    bcc :+
    cpy #5
    bcs :+
    lda #$FF
    sta PM + $300,x
:   inx
    cpx #PM_TOP + LINES * 8
    bne :--
    rts

sound_init:
    lda #0
    sta SKCTL
    lda #3
    sta SKCTL
    lda #0
    sta AUDCTL
    lda #$A6                    ; channels 1-3: pure tones
    sta AUDC1
    sta AUDC1+2
    sta AUDC1+4
    lda #$84                    ; channel 4: noise
    sta AUDC1+6
    rts

; Scroll, colours and positions of each line for the coming frame.
compute:
    lda frame                   ; players move at half speed
    lsr a
    sta slow
    ldx #0
    ldy #0
@l: txa
    asl a
    asl a
    asl a
    sta tmp
    lda frame
    asl a
    adc tmp
    sta tmp
    stx ptr                     ; (line number)
    tax
    lda wave,x                  ; s = wave + (frame & 127)
    ldx ptr
    sta tmp
    lda frame
    and #127
    clc
    adc tmp
    sta tmp
    and #15
    eor #15
    sta hs_tab,x
    cpx #LINES                  ; (entry LINES is for the last DLI: no line, no address)
    bcs :+
    lda tmp                     ; coarse: 4 bytes for each 16 colour clocks
    lsr a
    lsr a
    and #$FC
    sta DL_LMS,y
:
    lda line_col,x              ; each line's colour: a calm dusk gradient, fixed
    sta col_tab,x
    lda line_pcol,x             ; and its players' colour, muted
    sta pcol,x
    txa                         ; players: four phases a line
    asl a
    asl a
    asl a
    asl a
    adc slow
    stx ptr
    tax
    lda sine_x,x
    ldx ptr
    sta px0,x
    eor #$FF
    sta px2,x
    txa
    asl a
    asl a
    asl a
    asl a
    adc slow
    adc #64
    stx ptr
    tax
    lda sine_x,x
    ldx ptr
    sta px1,x
    eor #$FF
    sta px3,x
    iny
    iny
    iny
    inx
    cpx #LINES + 1
    beq :+
    jmp @l
:   rts

; DLI at the end of each line: set up the next one.
dli:
    pha
    txa
    pha
    ldx dli_n
    cpx #LINES
    bcc :+
    jmp frame_end
:   lda hs_tab,x
    sta HSCROL
    sta WSYNC
    lda col_tab,x
    sta COLPF1
    lda px0,x
    sta HPOSP0
    sta HPOSM0
    lda px1,x
    sta HPOSP0+1
    sta HPOSM0+1
    lda px2,x
    sta HPOSP0+2
    sta HPOSM0+2
    lda px3,x
    sta HPOSP0+3
    sta HPOSM0+3
    lda pcol,x
    sta COLPM0
    sta COLPM0+2
    eor #$40
    sta COLPM0+1
    sta COLPM0+3
    inx
    stx dli_n
    pla
    tax
    pla
    rti

; After the last line: colours for the title, sound, the next frame.
frame_end:
    lda #0
    sta dli_n
    sta COLPF2                  ; title background
    sta COLBK
    lda #$0A                    ; title text, soft grey
    sta COLPF1
    lda #$04                    ; mortar
    sta COLPF0
    tya
    pha
    lda frame
    lsr a
    lsr a
    lsr a
    and #15
    tax
    lda notes,x
    sta AUDF1
    txa
    eor #4
    tax
    lda notes,x
    sta AUDF1+2
    txa
    eor #8
    tax
    lda notes,x
    sta AUDF1+4
    lda frame
    sta AUDF1+6
    inc frame
    pla
    tay
    pla
    tax
    pla
    rti
