; RetroAssembly Atari 7800 stress test. See ../README.md.
;
; Every frame:
; - the title in 320A mode (character mode, indirect), the rest in 160A: MARIA's mode is
;   switched by display list interrupts;
; - 11 zones of 16 lines with 14 sprites each: 154 sprites, moving across and up and down
;   slowly (their graphics addresses change every frame), near MARIA's limit of DMA time a line,
;   so MARIA halts the CPU for most of every line;
; - a display list interrupt at every zone, changing the background and seven colours;
; - both TIA channels and the four POKEY channels play;
; - the CPU never idles.

INPTCTRL = $01
AUDC0    = $15
AUDC1    = $16
AUDF0    = $17
AUDF1    = $18
AUDV0    = $19
AUDV1    = $1A
BACKGRND = $20
P0C1     = $21
WSYNC    = $24
MSTAT    = $28
DPPH     = $2C
DPPL     = $30
CHARBASE = $34
OFFSET   = $38
CTRL     = $3C
POKEY    = $4000                ; AUDF1, AUDC1, ... AUDCTL $4008, SKCTL $400F

ZONES    = 11                   ; sprite zones
PER_ZONE = 14                   ; sprites in each
CTRL_160 = $40                  ; DMA on, 160A
CTRL_320 = $43                  ; DMA on, 320A

.segment "HEADER"               ; (ASCII, before the character map)
    .byte 1
    .byte "ATARI7800"
    .res 7, 0
    .byte "RetroAssembly stress test"
    .res 32 - 25, 0
    .byte $00, $00, $80, $00    ; ROM size (big-endian), without this header
    .byte $00, $01              ; cartridge type: POKEY at $4000
    .byte 1, 1                  ; joysticks
    .byte 0                     ; NTSC
    .byte 0                     ; no save device
    .res 100 - 59, 0
    .byte "ACTUAL CART DATA STARTS HERE"

.include "font.s"
.include "text-and-sine.s"

.segment "ZEROPAGE"
frame:  .res 1
last:   .res 1
dli_n:  .res 1
ptr:    .res 2
zone:   .res 1
spr:    .res 1
tmp:    .res 1
work:   .res 2
slow:   .res 1

.segment "BSS"
dls:    .res ZONES * (PER_ZONE * 4 + 2)
ZONE_DL_SIZE = PER_ZONE * 4 + 2

.segment "RODATA"
sine_x: SINE_TABLE 68, 72
sine_k: SINE_TABLE 4, 4
notes:  .byte 15, 13, 11, 10, 11, 13, 14, 15, 7, 8, 10, 11, 5, 6, 7, 8
pnotes: .byte 121, 96, 81, 72, 81, 96, 108, 121, 53, 60, 72, 81, 40, 45, 53, 60
text1:  .byte "RETROASSEMBLY ATARI 7800"
TEXT1_LEN = * - text1
text2:  .byte "STRESS TEST"
TEXT2_LEN = * - text2
end_dl: .byte 0, 0
title_dl1:
    .byte <text1, $60, >text1, (0 << 5) | ((-TEXT1_LEN) & 31), (160 - TEXT1_LEN * 4) / 2
    .byte 0, 0
title_dl2:
    .byte <text2, $60, >text2, (0 << 5) | ((-TEXT2_LEN) & 31), (160 - TEXT2_LEN * 4) / 2
    .byte 0, 0
; Display list list: 243 lines. DLI (bit 7) where the next zone needs setting up.
.macro ZONE_ENTRY dli, lines, dl
    .byte (dli << 7) | (lines - 1), >(dl), <(dl)
.endmacro
; (ProSystem raises a zone's DLI just before the zone, so each zone flags its own set-up.)
dll:
    ZONE_ENTRY 0, 16, end_dl
    ZONE_ENTRY 0, 9, end_dl
    ZONE_ENTRY 1, 8, title_dl1      ; DLI 0: 320A for the title
    ZONE_ENTRY 0, 8, title_dl2
.repeat ZONES, z
    ZONE_ENTRY 1, 16, dls + z * ZONE_DL_SIZE   ; DLI 1-11: 160A, this zone's colours
.endrep
    ZONE_ENTRY 1, 16, end_dl        ; DLI 12: below the sprites
    ZONE_ENTRY 1, 10, end_dl        ; DLI 13: end of the picture, next frame
; Colours: background and palettes 1-7 colour 1, a set for each zone
zone_bg:                        ; night: dark blue at the top, a shade lighter lower down
.repeat ZONES + 1, z
    .byte $90 | (z / 4)
.endrep
init_colours:                   ; P0C1-P7C3, 4 bytes apart like the registers (P0C2: the title)
    .byte $00, $0A, $00, 0
    .byte $34, $37, $00, 0      ; muted discs: colour 1 the disc, colour 2 its highlight
    .byte $C4, $C7, $00, 0
    .byte $84, $87, $00, 0
    .byte $14, $17, $00, 0
    .byte $54, $57, $00, 0
    .byte $A4, $A7, $00, 0
    .byte $64, $67, $00, 0

.segment "FONT"                 ; $C000: row r of each glyph in page $C7 - r (zone offset 7 at the top)
.repeat 8, p
    .repeat FONT_GLYPHS, g
        .byte .ident(.sprintf("F_%d_%d", g, 7 - p))
    .endrep
    .res 256 - FONT_GLYPHS, 0
.endrep

.segment "SPRITE"               ; $D000: the disc, 8 160A pixels (2 bytes) by 8 lines; row r in page $DF - r
.macro PIX2 v, mask             ; 4 pixels from 4 bits of the glyph: 01 outer, 10 inner
    .byte ((v >> 3) & 1) * $40 + ((v >> 2) & 1) * $10 + ((v >> 1) & 1) * $04 + (v & 1) * $01 + (((v & mask) >> 3) & 1) * $40 + (((v & mask) >> 2) & 1) * $10 + (((v & mask) >> 1) & 1) * $04 + ((v & mask) & 1) * $01
.endmacro
.repeat 16, p                   ; a disc (01) with a small highlight (10)
    .if p >= 8
        row .set .ident(.sprintf("F_%d_%d", T_DISC, 15 - p))
        hl .set ((15 - p = 1) || (15 - p = 2)) * $30
    .else
        row .set 0
        hl .set 0
    .endif
    PIX2 (row >> 4), (hl >> 4)
    PIX2 (row & 15), (hl & 15)
    .res 254, 0
.endrep

.segment "CODE"
start:
    sei
    cld
    lda #$07                    ; lock in 7800 mode, MARIA on, BIOS off
    sta INPTCTRL
    lda #$7F                    ; MARIA DMA off
    sta CTRL
    lda #0
    sta OFFSET
    ldx #$FF
    txs
    lda #0
    ldx #$40
:   sta $00,x                   ; zero page RAM
    inx
    bne :-
:   sta $1800,x                 ; $1800-$1FFF
    sta $1900,x
    sta $1A00,x
    sta $1B00,x
    sta $1C00,x
    sta $1D00,x
    sta $1E00,x
    sta $1F00,x
    inx
    bne :-

    jsr build_dls
    ldx #0
:   lda init_colours,x
    sta P0C1,x                  ; P0C1, P0C2, P0C3, then 1 byte skipped
    lda init_colours+1,x
    sta P0C1+1,x
    lda init_colours+2,x
    sta P0C1+2,x
    inx
    inx
    inx
    inx
    cpx #32
    bne :-
    lda #>dll
    sta DPPH
    lda #<dll
    sta DPPL
    lda #>font_page
    sta CHARBASE
    jsr sound_init
:   bit MSTAT                   ; wait for vblank to turn DMA on
    bpl :-
    lda #CTRL_160
    sta CTRL

main:
    jsr update
    lda frame
    sta last
:   lda work                    ; spin on arithmetic until the next frame
    asl a
    rol work+1
    adc #$29
    sta work
    lda frame
    cmp last
    beq :-
    jmp main

font_page = $C000

; Each zone's display list: 14 four-byte headers (graphics low byte, palette and width,
; graphics high byte, x), then the end.
build_dls:
    lda #<dls
    sta ptr
    lda #>dls
    sta ptr+1
    lda #0
    sta zone
@zone:
    ldy #0
    ldx #0
@spr:
    lda #$00                    ; ring graphics at $xx00
    sta (ptr),y
    iny
    txa                         ; palette 1-7, width 2 bytes
    and #7
    cmp #7
    bne :+
    lda #3
:   clc
    adc #1
    asl a
    asl a
    asl a
    asl a
    asl a
    ora #(-2) & 31
    sta (ptr),y
    iny
    lda #$D0
    sta (ptr),y
    iny
    lda #0
    sta (ptr),y
    iny
    inx
    cpx #PER_ZONE
    bne @spr
    lda #0
    sta (ptr),y
    iny
    sta (ptr),y
    lda ptr
    clc
    adc #ZONE_DL_SIZE
    sta ptr
    bcc :+
    inc ptr+1
:   inc zone
    lda zone
    cmp #ZONES
    bne @zone
    rts

; Positions for this frame: x across, and the graphics page (rows up and down).
update:
    lda frame                   ; half speed: slow, smooth motion
    lsr a
    sta slow
    lda #<dls
    sta ptr
    lda #>dls
    sta ptr+1
    lda #0
    sta zone
@zone:
    ldy #0
    lda #0
    sta spr
@spr:
    lda zone                    ; x: zone * 20 + sprite * 18 + frame / 2
    asl a
    asl a
    sta tmp
    asl a
    asl a
    adc tmp
    sta tmp
    lda spr
    asl a
    asl a
    asl a
    asl a
    adc spr
    adc spr
    adc tmp
    adc slow
    tax
    lda sine_x,x
    iny
    iny
    iny
    sta (ptr),y                 ; x
    dey
    txa                         ; down by 0-8 lines: graphics page $D0 + k (pages above are blank)
    asl a
    adc slow
    tax
    lda sine_k,x
    clc
    adc #$D0
    sta (ptr),y                 ; graphics high byte
    iny
    iny
    inc spr
    lda spr
    cmp #PER_ZONE
    bne @spr
    lda ptr
    clc
    adc #ZONE_DL_SIZE
    sta ptr
    bcc :+
    inc ptr+1
:   inc zone
    lda zone
    cmp #ZONES
    bne @zone
    rts

sound_init:
    lda #0
    sta POKEY+$0F
    sta POKEY+$08
    lda #3
    sta POKEY+$0F
    lda #$A5
    sta POKEY+$01
    sta POKEY+$03
    sta POKEY+$05
    lda #$83
    sta POKEY+$07
    lda #4
    sta AUDC0
    lda #8
    sta AUDC1
    lda #3
    sta AUDV1
    rts

sound_frame:
    lda frame
    lsr a
    lsr a
    lsr a
    and #15
    tax
    lda notes,x
    sta AUDF0
    lda frame
    and #7
    eor #7
    ora #4
    sta AUDV0
    lda frame
    and #31
    sta AUDF1
    lda pnotes,x
    sta POKEY+$00
    txa
    eor #4
    tax
    lda pnotes,x
    sta POKEY+$02
    txa
    eor #8
    tax
    lda pnotes,x
    sta POKEY+$04
    lda frame
    sta POKEY+$06
    rts

; Display list interrupts, in order down the screen (see dll).
nmi:
    pha
    txa
    pha
    ldx dli_n
    inc dli_n
    cpx #0
    bne :+
    sta WSYNC                   ; title: 320A
    lda #CTRL_320
    sta CTRL
    lda #0
    sta BACKGRND
    jmp @out
:   cpx #13
    bne :+
    lda #0                      ; end of the picture
    sta dli_n
    sta BACKGRND
    inc frame
    tya
    pha
    jsr sound_frame
    pla
    tay
    jmp @out
:   sta WSYNC                   ; zones: 160A, background and colour 1 of palettes 1-7
    lda #CTRL_160
    sta CTRL
    lda zone_bg-1,x
    sta BACKGRND
    lda init_colours+4          ; colour 1 of palettes 1-7, rewritten (unchanged: a calm look)
    sta P0C1+4
    lda init_colours+8
    sta P0C1+8
    lda init_colours+12
    sta P0C1+12
    lda init_colours+16
    sta P0C1+16
    lda init_colours+20
    sta P0C1+20
    lda init_colours+24
    sta P0C1+24
    lda init_colours+28
    sta P0C1+28
@out:
    pla
    tax
    pla
    rti

irq:
    rti

.segment "VECTORS"
    .byte $FF                   ; $FFF8
    .byte $87                   ; $FFF9: 7800 cartridge, code from $8000
    .word nmi, start, irq
