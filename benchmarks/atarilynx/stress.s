; RetroAssembly Atari Lynx stress test. See ../README.md.
;
; Every frame, into one of two frame buffers while Mikey shows the other:
; - Suzy draws a full-screen background sprite, 64 4-bit sprites scaled between 1x and
;   3.5x (a different size every frame), and the title, 34 one-bit sprites: about
;   40,000 pixels a frame;
; - Mikey's line timer interrupts on every line and changes the background colour (a
;   raster gradient that moves);
; - all four audio channels play;
; - the CPU works out the next frame while Suzy draws, and never idles otherwise.

.export _main
.forceimport __STARTUP__        ; cc65's Lynx start-up code (crt0), which calls _main
.export __EXEHDR__ : absolute = 1
.import __BANK0BLOCKSIZE__, __BANK1BLOCKSIZE__

; Suzy
HOFF     = $FC04
VOFF     = $FC06
VIDBAS   = $FC08
SCBNEXT  = $FC10
SPRGO    = $FC91
SPRSYS   = $FC92
; Mikey
TIM0BKUP = $FD00
TIM0CTLA = $FD01
TIM2BKUP = $FD08
TIM2CTLA = $FD09
AUDIO    = $FD20                ; 4 channels of 8 registers
MSTEREO  = $FD50
INTRST   = $FD80
INTSET   = $FD81
SDONEACK = $FD90
CPUSLEEP = $FD91
DISPCTL  = $FD92
PBKUP    = $FD93
DISPADR  = $FD94
GREEN0   = $FDA0
BLUERED0 = $FDB0
MAPCTL   = $FFF9

BUF0     = $A000                ; frame buffers, 160 x 102 x 4 bits
BUF1     = $C000
BALLS    = 64
SCB_SIZE = 23                   ; with sizes and a palette
TEXT_CHARS = 13 + 9 + 10        ; title characters, without spaces

.segment "EXEHDR"               ; .lnx header (ASCII, before the character map)
    .byte "LYNX"
    .word __BANK0BLOCKSIZE__, __BANK1BLOCKSIZE__
    .word 1
    .byte "RetroAssembly stress test"
    .res 32 - 25, 0
    .byte "RetroAssembly"
    .res 16 - 13, 0
    .byte 0                     ; no rotation
    .res 5, 0

.include "font.s"
.include "text-and-sine.s"

.segment "LOWCODE"               ; (the directory counts these; empty here)
.segment "ONCE"

.segment "ZEROPAGE"
frame:  .res 1
last:   .res 1
line:   .res 1
back:   .res 1                  ; 0: drawing into BUF0
ready:  .res 1                  ; a frame is drawn, to show at the next vblank
ptr:    .res 2
tmp:    .res 2
i:      .res 1
slow:   .res 1

.segment "BSS"
scb_bg:    .res SCB_SIZE
scb_balls: .res SCB_SIZE * BALLS
scb_text:  .res SCB_SIZE * TEXT_CHARS

.segment "RODATA"
sine_x: SINE_TABLE 70, 72
sine_y: SINE_TABLE 40, 42
sine_s: SINE_TABLE 80, 140       ; size: 0.25x-ish steps around 2.2x (x 256 / 4 later)
grad:   SINE_TABLE 1, 2
; Colours (Mikey: green, then blue << 4 | red). 0 background, 1-14 hues, 15 white.
; Calm: 0 night blue, pairs 1-14 a muted disc colour and its highlight, 15 soft grey.
greens:   .byte $1, $3, $5, $5, $7, $6, $8, $6, $8, $3, $5, $3, $5, $5, $7, $9
bluereds: .byte $41, $37, $59, $17, $39, $24, $46, $62, $84, $83, $A5, $76, $98, $65, $87, $99
; Title: a line, its y, its x for each character
title1: .byte "RETROASSEMBLY"
title2: .byte "ATARI LYNX"
title3: .byte "STRESS TEST"

; Sprite data, literal. A line: its length in bytes, the pixels, a pad byte (Suzy reads
; past the end of literal lines), then 0 to end.
ball:                           ; 4 bits a pixel: a disc in pen 1, a highlight in pen 2
.repeat 8, r
    .byte 6
    row .set .ident(.sprintf("F_%d_%d", T_DISC, r))
    inner .set (r = 1 || r = 2) * $30
    .repeat 4, k
        .byte ((((row >> (7 - k * 2)) & 1) + ((inner >> (7 - k * 2)) & 1)) << 4) | (((row >> (6 - k * 2)) & 1) + ((inner >> (6 - k * 2)) & 1))
    .endrep
    .byte 0
.endrep
    .byte 0
glyphs:                         ; 1 bit a pixel, 25 bytes a glyph
.repeat FONT_GLYPHS, g
    .repeat 8, r
        .byte 3, .ident(.sprintf("F_%d_%d", g, r)), 0
    .endrep
    .byte 0
.endrep
glyph_lo:
.repeat FONT_GLYPHS, g
    .byte <(glyphs + 25 * g)
.endrep
glyph_hi:
.repeat FONT_GLYPHS, g
    .byte >(glyphs + 25 * g)
.endrep
pixel:                          ; one pixel, for the background
    .byte 3, $00, 0, 0

.segment "CODE"
_main:
    sei
    lda #$0C                    ; RAM under the ROM and the vectors
    sta MAPCTL
    lda #<irq
    sta $FFFE
    lda #>irq
    sta $FFFF
    stz HOFF
    stz HOFF+1
    stz VOFF
    stz VOFF+1
    ldx #15
:   lda greens,x
    sta GREEN0,x
    lda bluereds,x
    sta BLUERED0,x
    dex
    bpl :-
    jsr build_scbs
    jsr sound_init
    lda #<BUF1                  ; show BUF1, draw into BUF0
    sta DISPADR
    lda #>BUF1
    sta DISPADR+1
    stz back
    stz ready
    lda #$0D                    ; colour, 4 bits, video DMA on
    sta DISPCTL
    lda #$FF                    ; acknowledge everything, then line and frame interrupts on
    sta INTRST
    lda #$80
    tsb TIM0CTLA
    tsb TIM2CTLA
    cli

main:
    jsr update
    jsr draw
    lda #1
    sta ready
:   lda ready                   ; spin until the vblank shows it
    bne :-
    bra main

; Background: a 1x1 sprite in pen 0, stretched over the screen. Balls: 4 bits a pixel,
; sized. Text: 1 bit a pixel, white. All chained in that order.
build_scbs:
    ; background
    lda #$01                    ; 1 bit a pixel, background (draws pen 0 too)
    sta scb_bg+0
    lda #$90                    ; literal, sizes, palette
    sta scb_bg+1
    lda #$20                    ; no collision
    sta scb_bg+2
    lda #<scb_balls
    sta scb_bg+3
    lda #>scb_balls
    sta scb_bg+4
    lda #<pixel
    sta scb_bg+5
    lda #>pixel
    sta scb_bg+6
    stz scb_bg+7
    stz scb_bg+8
    stz scb_bg+9
    stz scb_bg+10
    stz scb_bg+11
    lda #160
    sta scb_bg+12               ; width 160.0
    stz scb_bg+13
    lda #102
    sta scb_bg+14               ; height 102.0
    stz scb_bg+15               ; palette: pen 0 -> colour 0
    ldx #1
:   stz scb_bg+15,x
    inx
    cpx #8
    bne :-

    ; balls
    lda #<scb_balls
    sta ptr
    lda #>scb_balls
    sta ptr+1
    stz i
@ball:
    ldy #0
    lda #$C5                    ; 4 bits a pixel, no collision
    sta (ptr),y
    iny
    lda #$90
    sta (ptr),y
    iny
    lda #$20
    sta (ptr),y
    iny
    lda ptr                     ; next
    clc
    adc #SCB_SIZE
    sta (ptr),y
    iny
    lda ptr+1
    adc #0
    sta (ptr),y
    iny
    lda #<ball
    sta (ptr),y
    iny
    lda #>ball
    sta (ptr),y
    ldy #15                     ; palette: pens 1, 2 -> a hue and the next
    lda i
    and #7
    asl a
    inc a                       ; 1, 3, ... 13
    sta tmp
    sta (ptr),y                 ; pens 0, 1
    iny
    inc a
    asl a
    asl a
    asl a
    asl a
    ora #3
    sta (ptr),y                 ; pens 2, 3
    lda ptr
    clc
    adc #SCB_SIZE
    sta ptr
    bcc :+
    inc ptr+1
:   inc i
    lda i
    cmp #BALLS
    bne @ball

    ; text: the last ball links to the first character
    ldy #3
    sec
    lda ptr
    sbc #SCB_SIZE
    sta tmp
    lda ptr+1
    sbc #0
    sta tmp+1
    lda #<scb_text
    sta (tmp),y
    iny
    lda #>scb_text
    sta (tmp),y
    lda #<scb_text
    sta ptr
    lda #>scb_text
    sta ptr+1
    ldx #0                      ; index into the title text
@char:
    lda title1,x
    beq @next                   ; spaces: no sprite
    sta tmp                     ; glyph
    ldy #0
    lda #$05                    ; 1 bit a pixel, no collision
    sta (ptr),y
    iny
    lda #$90
    sta (ptr),y
    iny
    lda #$20
    sta (ptr),y
    iny
    lda ptr
    clc
    adc #SCB_SIZE
    sta (ptr),y
    iny
    lda ptr+1
    adc #0
    sta (ptr),y
    iny
    phx                         ; data: glyphs + 25 * glyph
    ldx tmp
    lda glyph_lo,x
    sta (ptr),y
    iny
    lda glyph_hi,x
    sta (ptr),y
    iny
    plx
    jsr char_pos                ; Y = 7: x, y
    lda #$00
    sta (ptr),y                 ; sizes 1.0
    iny
    lda #$01
    sta (ptr),y
    iny
    lda #$00
    sta (ptr),y
    iny
    lda #$01
    sta (ptr),y
    iny
    lda #$0F                    ; pen 1 -> white
    sta (ptr),y
    lda ptr
    clc
    adc #SCB_SIZE
    sta ptr
    bcc @next
    inc ptr+1
@next:
    inx
    cpx #13 + 10 + 11
    bne @char
    sec                         ; end the chain at the last character
    lda ptr
    sbc #SCB_SIZE
    sta tmp
    lda ptr+1
    sbc #0
    sta tmp+1
    ldy #4
    lda #0
    sta (tmp),y
    rts

; Writes x (2 bytes) and y (2 bytes) of title character X at (ptr),Y; Y ends at 11.
char_pos:
    cpx #13
    bcs :+
    txa                         ; line 1: 13 characters from x = 28, y = 6
    asl a
    asl a
    asl a
    adc #28
    pha
    lda #6
    bra @put
:   cpx #23
    bcs :+
    txa                         ; line 2: 10 from x = 40, y = 18
    sec
    sbc #13
    asl a
    asl a
    asl a
    adc #40
    pha
    lda #18
    bra @put
:   txa                         ; line 3: 11 from x = 36, y = 30
    sec
    sbc #23
    asl a
    asl a
    asl a
    adc #36
    pha
    lda #30
@put:
    sta tmp
    pla
    sta (ptr),y
    iny
    lda #0
    sta (ptr),y
    iny
    lda tmp
    sta (ptr),y
    iny
    lda #0
    sta (ptr),y
    iny
    rts

; Ball positions and sizes for this frame.
update:
    lda frame
    lsr a
    sta slow
    lda #<scb_balls
    sta ptr
    lda #>scb_balls
    sta ptr+1
    stz i
@l: lda i                       ; x = sine(i * 4 + frame / 2): slow
    asl a
    asl a
    adc slow
    tax
    lda sine_x,x
    ldy #7
    sta (ptr),y
    iny
    lda #0
    sta (ptr),y
    iny
    lda i                       ; y = sine(i * 12 + frame / 2)
    asl a
    asl a
    sta tmp
    asl a
    adc tmp
    adc slow
    tax
    lda sine_y,x
    sta (ptr),y
    iny
    lda #0
    sta (ptr),y
    iny
    lda i                       ; size: 1x to 4x, breathing slowly
    asl a
    asl a
    asl a
    adc slow
    tax
    lda sine_s,x
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a                       ; integer part 0-3
    inc a
    sta tmp
    lda sine_s,x
    asl a
    asl a                       ; fraction
    sta (ptr),y                 ; h size
    iny
    lda tmp
    sta (ptr),y
    iny
    lda sine_s,x
    asl a
    asl a
    sta (ptr),y                 ; v size
    iny
    lda tmp
    sta (ptr),y
    lda ptr
    clc
    adc #SCB_SIZE
    sta ptr
    bcc :+
    inc ptr+1
:   inc i
    lda i
    cmp #BALLS
    bne @l
    rts

; Suzy draws the chain into the back buffer; the CPU sleeps until it is done (interrupts
; wake it on every line).
draw:
    lda back
    bne :+
    lda #<BUF0
    sta VIDBAS
    lda #>BUF0
    sta VIDBAS+1
    bra :++
:   lda #<BUF1
    sta VIDBAS
    lda #>BUF1
    sta VIDBAS+1
:   lda #<scb_bg
    sta SCBNEXT
    lda #>scb_bg
    sta SCBNEXT+1
    lda #1
    sta SPRGO
    stz SDONEACK
:   stz CPUSLEEP
    lda SPRSYS
    lsr a
    bcs :-
    stz SDONEACK
    rts

sound_init:
    stz MSTEREO                 ; all channels, both sides
    ldx #0
:   lda #$30                    ; volume
    sta AUDIO+0,x
    lda #$01                    ; feedback taps: a square wave
    sta AUDIO+1,x
    lda #$01
    sta AUDIO+3,x
    lda #100
    sta AUDIO+4,x
    lda #$1C                    ; reload, count, 62.5 kHz clock
    sta AUDIO+5,x
    txa
    clc
    adc #8
    tax
    cpx #32
    bne :-
    lda #$35                    ; channel 3: noise taps
    sta AUDIO+24+1
    rts

sound_frame:
    lda frame
    lsr a
    lsr a
    lsr a
    and #15
    tax
    lda notes,x
    sta AUDIO+4
    txa
    eor #4
    tax
    lda notes,x
    sta AUDIO+8+4
    txa
    eor #8
    tax
    lda notes,x
    sta AUDIO+16+4
    lda frame
    sta AUDIO+24+4
    rts

notes: .byte 120, 100, 90, 80, 90, 100, 110, 120, 60, 67, 80, 90, 40, 45, 53, 60

; Line timer: next line's background colour. Frame timer: show the frame Suzy finished.
irq:
    pha
    phx
    lda INTSET
    bit #$01
    beq @not_line
    lda frame                   ; a gradient drifting slowly down the screen
    lsr a
    clc
    adc line
    tax
    lda grad,x                  ; dark blue, shading gently
    sta GREEN0
    clc
    adc #2
    asl a
    asl a
    asl a
    asl a
    ora #$01
    sta BLUERED0
    inc line
    lda #$01
    sta INTRST
@not_line:
    lda INTSET
    bit #$04
    beq @out
    stz line
    inc frame
    lda ready
    beq @noswap
    lda back                    ; show what was drawn, draw into the other
    bne :+
    lda #<BUF0
    sta DISPADR
    lda #>BUF0
    sta DISPADR+1
    bra :++
:   lda #<BUF1
    sta DISPADR
    lda #>BUF1
    sta DISPADR+1
:   lda back
    eor #1
    sta back
    stz ready
@noswap:
    phy
    jsr sound_frame
    ply
    lda #$04
    sta INTRST
@out:
    plx
    pla
    rti
