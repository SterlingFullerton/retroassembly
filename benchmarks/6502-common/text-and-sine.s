; Included, not assembled alone.
; Text: maps .byte strings to the tile numbers of font.txt
; (space = 0, A-Z = 1-26, 0-9 = 27-36).
.charmap $20, 0
.repeat 26, i
    .charmap $41 + i, 1 + i
.endrep
.repeat 10, i
    .charmap $30 + i, 27 + i
.endrep

; CENTERED width, "TEXT": the text padded with spaces (tile 0) to width, centred.
.macro CENTERED width, str
    .res ((width) - .strlen(str)) / 2, 0
    .byte str
    .res (width) - .strlen(str) - ((width) - .strlen(str)) / 2, 0
.endmacro

; SINE_TABLE amp, mid: 256 bytes, mid + amp * sin(2 pi i / 256).
; Bhaskara's approximation, so ca65 can work it out in integers (error under 0.2 %).
.macro SINE_TABLE amp, mid
    .repeat 256, i
        .if i < 128
            .byte <((mid) + (amp) * 16 * ((i) * (128 - (i))) / (81920 - 4 * ((i) * (128 - (i)))))
        .else
            .byte <((mid) - (amp) * 16 * ((i - 128) * (256 - (i))) / (81920 - 4 * ((i - 128) * (256 - (i)))))
        .endif
    .endrep
.endmacro

; ABS_SINE_TABLE amp: 256 bytes, |amp * sin(2 pi i / 256)| (the sign is bit 7 of i).
.macro ABS_SINE_TABLE amp
    .repeat 256, i
        .byte (amp) * 16 * ((i & 127) * (128 - (i & 127))) / (81920 - 4 * ((i & 127) * (128 - (i & 127))))
    .endrep
.endmacro
