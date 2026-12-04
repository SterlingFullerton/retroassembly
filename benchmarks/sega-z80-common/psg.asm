; The SN76489 sound chip's part of the Master System, Game Gear and SG-1000 stress tests: all three tone channels
; play an arpeggio, an octave apart, with their own volume envelopes, over a white-noise beat. Every channel is
; written every frame. Uses the RAM word "frame"
.DEFINE PSG_PORT $7F

.SECTION "Sound" FREE
SoundInit:
.IFDEF GAMEGEAR
  ld a,$FF            ; every channel on both speakers
  out ($06),a
.ENDIF
  ld a,$E5            ; noise: white, the middle rate
  out (PSG_PORT),a
  ret

; One tone channel: its number and its latch bits
.MACRO TONE ARGS CHANNEL, LATCH
  ld a,c
  rrca
  rrca
  rrca
  add a,CHANNEL*2
  and 7
  add a,a
  ld e,a
  ld d,0
  ld hl,PsgTones+CHANNEL*16
  add hl,de
  ld a,(hl)           ; the low 4 bits of the 10-bit tone value
  and $0F
  or LATCH
  out (PSG_PORT),a
  ld a,(hl)           ; then the high 6
  rrca
  rrca
  rrca
  rrca
  and $0F
  ld b,a
  inc hl
  ld a,(hl)
  rlca
  rlca
  rlca
  rlca
  and $30
  or b
  out (PSG_PORT),a
  ld a,c              ; volume: this channel's step of the envelope
  add a,CHANNEL*5
  and 7
  ld e,a
  ld hl,Envelope
  add hl,de
  ld a,(hl)
  or LATCH|$10
  out (PSG_PORT),a
.ENDM

SoundFrame:
  ld a,(frame)
  ld c,a
  TONE 0, $80
  TONE 1, $A0
  TONE 2, $C0
  ld a,c              ; the noise: loud on every eighth frame, quiet between
  and 7
  ld a,$F3
  jr z,+
  ld a,$FC
+ out (PSG_PORT),a
  ret

Envelope:
  .DB 2, 3, 4, 5, 6, 8, 10, 12
.ENDS
