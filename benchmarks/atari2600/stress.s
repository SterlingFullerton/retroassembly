; RetroAssembly Atari 2600 stress test. See ../README.md.
;
; The kernel races the beam on every one of the 192 lines:
; - 80 lines of title in an asymmetric playfield: all six playfield writes and a colour
;   on every line, timed to the beam;
; - 112 lines in 4 bands: both players repositioned in each band (HMOVE), each with three
;   copies, so 24 sprites a frame, the same set every frame: no flicker, which flashes;
;   every line changes both players' graphics, the side walls and the background colour.
; Both sound channels play; the vertical blank and overscan do the frame's arithmetic.

.include "text-and-sine.s"

VSYNC  = $00
VBLANK = $01
WSYNC  = $02
NUSIZ0 = $04
NUSIZ1 = $05
COLUP0 = $06
COLUP1 = $07
COLUPF = $08
COLUBK = $09
CTRLPF = $0A
PF0    = $0D
PF1    = $0E
PF2    = $0F
RESP0  = $10
RESP1  = $11
AUDC0  = $15
AUDC1  = $16
AUDF0  = $17
AUDF1  = $18
AUDV0  = $19
AUDV1  = $1A
GRP0   = $1B
GRP1   = $1C
HMP0   = $20
HMP1   = $21
HMOVE  = $2A
HMCLR  = $2B
INTIM  = $0284
TIM64T = $0296

BANDS      = 4
DRAW_LINES = 25                 ; lines drawn in each band, after 3 to position

.segment "ZEROPAGE"
frame:  .res 1
band:   .res 1
lc:     .res 1                  ; line counter for walls and shades
ptr0:   .res 2
ptr1:   .res 2
g0:     .res 1
g1:     .res 1
tmp:    .res 1
work:   .res 2
slow:   .res 1
bx0:    .res BANDS              ; per band: positions, shape offsets, colours
bx1:    .res BANDS
bph0:   .res BANDS
bph1:   .res BANDS
bcol0:  .res BANDS
bcol1:  .res BANDS

.segment "RODATA"
.include "tables.s"             ; (shapes first: they share a page)
sine_x:  SINE_TABLE 58, 70
sine_ph: SINE_TABLE 4, 4
notes:   .byte 15, 13, 11, 10, 11, 13, 14, 15, 7, 8, 10, 11, 5, 6, 7, 8

.segment "CODE"
reset:
    sei
    cld
    ldx #0
    txa
:   dex                         ; clear RAM and the TIA, stack at $FF
    txs
    pha
    bne :-

frame_loop:
    lda #2                      ; vertical sync, 3 lines
    sta VBLANK
    sta VSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    lda #0
    sta VSYNC
    lda #43                     ; vertical blank: 37 lines
    sta TIM64T
    jsr frame_logic
:   lda INTIM
    bne :-
    sta WSYNC
    lda #0
    sta VBLANK

    ; ---- title: asymmetric playfield, 80 lines ----
    lda #0
    sta CTRLPF
    sta COLUBK
    ldy #TEXT_LINES - 1
text_line:
    sta WSYNC                   ; (no HMOVE here: the title's background is black anyway)
    lda text_col,y              ; 7
    sta COLUPF
    lda text_pf0l,y             ; 14
    sta PF0
    lda text_pf1l,y             ; 21
    sta PF1
    lda text_pf2l,y             ; 28
    sta PF2
    lda text_pf0r,y             ; 35: after the left PF0, before the right
    sta PF0
    lda text_pf1r,y             ; 42
    sta PF1
    nop
    lda text_pf2r,y             ; 51: after the left PF2, before the right
    sta PF2
    dey
    bpl text_line

    ; ---- 4 bands of sprites ----
    lda #1                      ; reflected playfield: walls both sides
    sta CTRLPF
    lda #$06                    ; three copies of each player, medium apart
    sta NUSIZ0
    sta NUSIZ1
    lda #$82                    ; side panels: dark blue
    sta COLUPF
    lda #>gfx_ball              ; both shapes are in one page
    sta ptr0+1
    sta ptr1+1
    lda #0
    sta PF0
    sta PF2
    sta band
band_loop:
    lda #0
    sta GRP0
    sta GRP1
    ldx band
    lda bx0,x
    sta WSYNC                   ; line 1: player 0's position
    sta HMOVE                   ; on every sprite-area line, so its blank is an even black
                                ; column at the left (moves nothing: motion registers clear)
    sec
:   sbc #15                     ; 5 cycles a step of 15 pixels
    bcs :-
    eor #7
    asl a
    asl a
    asl a
    asl a
    sta HMP0
    sta RESP0
    lda bx1,x
    sta WSYNC                   ; line 2: player 1's
    sta HMOVE
    sec
:   sbc #15
    bcs :-
    eor #7
    asl a
    asl a
    asl a
    asl a
    sta HMP1
    sta RESP1
    sta WSYNC                   ; line 3: fine positions, colours, shapes
    sta HMOVE
    lda bcol0,x
    sta COLUP0
    lda bcol1,x
    sta COLUP1
    lda bph0,x
    sta ptr0
    lda bph1,x
    sta ptr1
    sta HMCLR                   ; 34: so the HMOVEs on the next lines move nothing
    ldy #DRAW_LINES - 1
draw_line:
    lda (ptr0),y
    sta g0
    lda (ptr1),y
    sta g1
    inc lc
    ldx lc
    sta WSYNC
    sta HMOVE                   ; 3
    lda shades,x                ; 10
    sta COLUBK
    lda walls,x                 ; 17
    sta PF1
    lda g0                      ; 23
    sta GRP0
    lda g1                      ; 29
    sta GRP1
    dey
    bpl draw_line
    inc band
    lda band
    cmp #BANDS
    bne band_loop

    sta WSYNC                   ; end of the last line
    lda #2
    sta VBLANK
    lda #0
    sta GRP0
    sta GRP1
    sta PF0
    sta PF1
    sta PF2
    sta COLUBK
    lda #34                     ; overscan: 29 lines
    sta TIM64T
    jsr sound
:   lda INTIM
    bne :-
    sta WSYNC
    jmp frame_loop

; Positions and shapes of the bands' sprites for the coming frame, moving smoothly; the
; same sprites every frame, in colours that stay the same.
frame_logic:
    inc frame
    lda frame                   ; half speed: slow, smooth motion
    lsr a
    sta slow
    lda #0                      ; the background shades stay put
    sta lc
    ldx #BANDS - 1
@b: txa
    asl a
    asl a
    asl a
    asl a
    asl a
    asl a                       ; band * 64
    sta tmp
    lda #0
    clc
    adc tmp
    adc slow
    tay
    lda sine_x,y
    sta bx0,x
    tya
    eor #$40
    tay
    lda sine_x,y
    sta bx1,x
    tya
    adc slow
    tay
    lda sine_ph,y               ; shape offsets: vertical movement in the band
    clc
    adc #<gfx_ball
    sta bph0,x
    tya
    eor #$80
    tay
    lda sine_ph,y
    clc
    adc #<gfx_ship
    sta bph1,x
    lda band_col0,x             ; each band's colours stay put: changing them every few frames flashes
    sta bcol0,x
    lda band_col1,x
    sta bcol1,x
    dex
    bpl @b
    ldx #40                     ; filler arithmetic, as a game's logic would do
@w: lda work
    asl a
    rol work+1
    bcc :+
    eor #$2D
:   adc frame
    sta work
    dex
    bne @w
    rts

sound:
    lda frame
    lsr a
    lsr a
    lsr a
    and #15
    tax
    lda notes,x
    sta AUDF0
    lda #4                      ; pure tone
    sta AUDC0
    lda frame
    and #7
    eor #7
    ora #4
    sta AUDV0
    lda #8                      ; noise
    sta AUDC1
    lda frame
    and #31
    sta AUDF1
    lda #3
    sta AUDV1
    rts

; Each band's two sprite colours: warm and cool pairs, bright enough to read on dark blue
band_col0: .byte $26, $C6, $46, $A6
band_col1: .byte $96, $36, $D6, $16

.segment "VECTORS"
    .word reset, reset, reset
