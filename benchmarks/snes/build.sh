#!/bin/sh
# Builds the SNES / Super Famicom stress test into out/snes.sfc (see ../README.md)
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 --cpu 65816 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C snes.cfg -o out/snes.sfc build/stress.o
run python3 checksum.py out/snes.sfc
echo "out/snes.sfc"
