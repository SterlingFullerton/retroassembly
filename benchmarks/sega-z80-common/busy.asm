; Work for the Z80 between frames, so it never waits idle: a pseudo-random sequence stirred into a small buffer,
; 16 bytes at a time so a new frame is noticed quickly. Uses the RAM byte "workSeed" (never 0) and "WorkBuffer"
.SECTION "Busy work" FREE
BusyWork:
  ld hl,WorkBuffer
  ld a,(workSeed)
  ld b,16
- add a,a
  jr nc,+
  xor $1D
+ ld c,a
  add a,(hl)
  ld (hl),a
  inc hl
  ld a,c
  djnz -
  ld (workSeed),a
  ret
.ENDS
