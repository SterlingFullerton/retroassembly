#!/bin/sh
# Builds the Channel F stress test into out/channelf.bin (see ../README.md), with asl in the image
# ../asl-common/Dockerfile makes. It needs the console's BIOS to run, like any cartridge
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py small > build/font.inc
  asl -q -i . -L -olist build/stress.lst -o build/stress.p stress.asm
  p2bin -q -l 0xFF -r "\$800-\$FFF" build/stress.p out/channelf.bin'
echo "out/channelf.bin"
