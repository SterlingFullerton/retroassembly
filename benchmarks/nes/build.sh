#!/bin/sh
# Builds the NES / Famicom stress test into out/nes.nes (see ../README.md)
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C nes.cfg -o out/nes.nes build/stress.o
echo "out/nes.nes"
