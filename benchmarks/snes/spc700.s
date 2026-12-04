; Included, not assembled alone.
; The few SPC700 instructions the sound program uses, as ca65 macros (ca65 has no SPC700).
; Operands: dp = direct page byte, abs = 16-bit address, imm = byte, target = label.

.macro MOV_A_IMM imm
    .byte $E8, imm
.endmacro
.macro MOV_X_IMM imm
    .byte $CD, imm
.endmacro
.macro MOV_Y_IMM imm
    .byte $8D, imm
.endmacro
.macro MOV_DP_IMM dp, imm
    .byte $8F, imm, dp
.endmacro
.macro MOV_DP_A dp
    .byte $C4, dp
.endmacro
.macro MOV_A_DP dp
    .byte $E4, dp
.endmacro
.macro MOV_Y_DP dp
    .byte $EB, dp
.endmacro
.macro MOV_A_ABSX abs
    .byte $F5, <(abs), >(abs)
.endmacro
.macro MOV_A_Y
    .byte $DD
.endmacro
.macro MOV_Y_A
    .byte $FD
.endmacro
.macro INC_X
    .byte $3D
.endmacro
.macro INC_DP dp
    .byte $AB, dp
.endmacro
.macro CMP_X_IMM imm
    .byte $C8, imm
.endmacro
.macro CMP_Y_IMM imm
    .byte $AD, imm
.endmacro
.macro OR_A_IMM imm
    .byte $08, imm
.endmacro
.macro AND_A_IMM imm
    .byte $28, imm
.endmacro
.macro ADC_A_IMM imm
    .byte $88, imm
.endmacro
.macro ADC_A_DP dp
    .byte $84, dp
.endmacro
.macro CLRC
    .byte $60
.endmacro
.macro ASL_A
    .byte $1C
.endmacro
.macro LSR_A
    .byte $5C
.endmacro
.macro MUL_YA
    .byte $CF
.endmacro
.macro DIV_YA_X
    .byte $9E
.endmacro
.macro BNE_ target
    .byte $D0, <((target) - (* + 2))
.endmacro
.macro BEQ_ target
    .byte $F0, <((target) - (* + 2))
.endmacro
.macro BRA_ target
    .byte $2F, <((target) - (* + 2))
.endmacro
