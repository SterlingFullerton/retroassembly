#!/bin/sh
# Builds the PC Engine / TurboGrafx-16 stress test into out/pcengine.pce (see ../README.md)
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 --cpu huc6280 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C pce.cfg -o out/pcengine.pce build/stress.o
echo "out/pcengine.pce"
