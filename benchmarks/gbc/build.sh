#!/bin/sh
# Builds the Game Boy Color stress test into out/gbc.gbc (see ../README.md), with RGBDS in the image ../asl-common/Dockerfile makes
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py gb db extra > build/font.inc
  python3 ../asl-common/tables.py sine > build/sine.inc
  python3 ../asl-common/tables.py rainbow555 > build/rainbow.inc
  rgbasm -o build/stress.o stress.asm
  rgblink -o out/gbc.gbc build/stress.o
  rgbfix -v -j -p 0xFF -C -t "RA STRESS" -m 0x00 -r 0x00 out/gbc.gbc'
echo "out/gbc.gbc"
