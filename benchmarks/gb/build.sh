#!/bin/sh
# Builds the Game Boy stress test into out/gb.gb (see ../README.md), with RGBDS in the image ../asl-common/Dockerfile makes
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py gb db extra > build/font.inc
  python3 ../asl-common/tables.py sine > build/sine.inc
  rgbasm -o build/stress.o stress.asm
  rgblink -o out/gb.gb build/stress.o
  rgbfix -v -j -p 0xFF -t "STRESS TEST" -m 0x00 -r 0x00 out/gb.gb'
echo "out/gb.gb"
