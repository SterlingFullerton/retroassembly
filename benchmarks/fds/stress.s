; RetroAssembly Famicom Disk System stress test. See ../README.md and mkdisk.py.
;
; The NES test's load (nes-shared.s: 64 sprites, 8 to a line, sprite-0 split, five APU
; channels with looping DMC, a CPU that never idles), with the FDS's own hardware for the
; rest: its timer IRQ splits the screen every 8 lines (24 horizontal scroll changes) and
; its wavetable channel plays too.

.include "font.s"
.include "text-and-sine.s"

.define CONSOLE_NAME "FAMICOM DISK SYSTEM"

.include "nes-shared.s"

FDS_TIMER_LO  = $4020
FDS_TIMER_HI  = $4021
FDS_TIMER_CTL = $4022
FDS_IO_ENABLE = $4023
FDS_CONTROL   = $4025
FDS_STATUS    = $4030
FDS_WAVE      = $4040
FDS_VOLUME    = $4080
FDS_FREQ_LO   = $4082
FDS_FREQ_HI   = $4083
FDS_MOD_FREQ  = $4087
FDS_MASTER    = $4089
BAND_CYCLES   = 909             ; 8 lines of 113.67 CPU cycles

.segment "DMC"
dmc_sample: DMC_SAMPLE

.segment "RODATA"
fds_wave:                       ; 64 steps, 6 bits: a ramp with a step in it
.repeat 64, i
    .byte (i * 63 / 63 + (i & 16) * 2) & 63
.endrep
fds_freq: .word 520, 656, 780, 876, 780, 656, 584, 520, 1168, 1040, 876, 780, 1752, 1560, 1312, 1168

.segment "CODE"
; The BIOS calls NMI vector 3 at the first vblank after file 4 turned NMIs on, in the
; middle of loading file 5. Nothing of the BIOS's is needed after that.
boot:
    sei
    cld
    ldx #$FF
    txs
    inx
    stx PPUCTRL
    stx PPUMASK
    stx FDS_TIMER_CTL
    stx $4010
    lda #$40
    sta $4017
    lda #$26                    ; motor off, transfer reset, read mode, vertical mirroring
    sta FDS_CONTROL
    lda #$03                    ; disk registers (for the timer) and sound on
    sta FDS_IO_ENABLE
    bit PPUSTATUS
:   bit PPUSTATUS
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
    lda #$80                    ; the BIOS's NMI handler now calls NMI vector 2
    sta $0100
    lda #$C0                    ; and its IRQ handler our IRQ vector
    sta $0101
    lda #$FF
:   sta oam,x
    inx
    bne :-
:   bit PPUSTATUS
    bpl :-

    jsr ppu_fill
    jsr sound_init
    jsr fds_sound_init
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
    lda frame                   ; sprite 0 hit (line 34): bands start 8 lines on
    cmp last
    bne :+
    lda #<BAND_CYCLES
    sta FDS_TIMER_LO
    lda #>BAND_CYCLES
    sta FDS_TIMER_HI
    lda #$03                    ; repeat, enable
    sta FDS_TIMER_CTL
:   jsr update_sprites
    jmp main

fds_sound_init:
    lda #$80                    ; wavetable writable
    sta FDS_MASTER
    ldx #0
:   lda fds_wave,x
    sta FDS_WAVE,x
    inx
    cpx #64
    bne :-
    lda #$00                    ; full master volume, wavetable playing
    sta FDS_MASTER
    lda #$A0                    ; direct volume, gain 32
    sta FDS_VOLUME
    lda #$80                    ; no modulation
    sta FDS_MOD_FREQ
    rts

nmi:
    pha
    txa
    pha
    tya
    pha
    lda #0
    sta FDS_TIMER_CTL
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
    sta irq_band
    lda #%00011110
    sta PPUMASK
    jsr compute_bands
    jsr sound_frame
    lda frame                   ; FDS wavetable channel follows the melody
    lsr a
    lsr a
    and #$1E
    tax
    lda fds_freq,x
    sta FDS_FREQ_LO
    lda fds_freq+1,x
    sta FDS_FREQ_HI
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
    lda FDS_STATUS              ; acknowledge
    ldx irq_band
    cpx #NBANDS
    bcc :+
    lda #0                      ; past the last band: stop until the next frame
    sta FDS_TIMER_CTL
    beq @out
:   bit PPUSTATUS               ; reset the write toggle
    lda band_x,x
    sta PPUSCROLL
    sta PPUSCROLL
    lda band_ctrl,x
    sta PPUCTRL
    inx
    stx irq_band
@out:
    pla
    tax
    pla
    rti

.segment "VECTORS"
    .word nmi                   ; NMI 1
    .word nmi                   ; NMI 2
    .word boot                  ; NMI 3: the first NMI, during loading
    .word boot                  ; reset
    .word irq

.segment "CHARS"
    NES_PATTERN_TABLE           ; $0000: background
    NES_PATTERN_TABLE           ; $1000: sprites
