#!/bin/sh
# Builds the Odyssey² stress test into out/odyssey2.bin (see ../README.md), with asl in the image
# ../asl-common/Dockerfile makes. It needs the console's BIOS to run, like any cartridge
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 text.py > build/text.inc
  asl -q -i . -L -olist build/stress.lst -o build/stress.p stress.asm
  p2bin -q -l 0xFF -r "\$400-\$BFF" build/stress.p out/odyssey2.bin'
echo "out/odyssey2.bin"
