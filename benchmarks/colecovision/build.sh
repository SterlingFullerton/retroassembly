#!/bin/sh
# Builds the ColecoVision stress test into out/colecovision.col (see ../README.md), with asl in the image
# ../asl-common/Dockerfile makes. It needs the console's BIOS to run, like any cartridge
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py 1bpp db extra > build/font.inc
  python3 ../asl-common/tables.py sine > build/sine.inc
  asl -q -i . -L -olist build/stress.lst -o build/stress.p stress.asm
  p2bin -q -l 0xFF -r "\$8000-\$9FFF" build/stress.p out/colecovision.col'
echo "out/colecovision.col"
