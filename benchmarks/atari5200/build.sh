#!/bin/sh
# Builds the Atari 5200 stress test into out/atari5200.a52 (see ../README.md).
# It needs the console's BIOS (5200.rom) to run, which isn't part of this.
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C atari5200.cfg -o out/atari5200.a52 build/stress.o
echo "out/atari5200.a52"
