#!/bin/sh
# Builds the Atari 7800 stress test into out/atari7800.a78 (see ../README.md)
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C atari7800.cfg -o out/atari7800.a78 build/stress.o
echo "out/atari7800.a78"
