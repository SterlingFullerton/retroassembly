#!/bin/sh
# Builds the Neo Geo Pocket Color stress test into out/ngpc.ngc (see ../README.md), with asl in the image ../asl-common/Dockerfile makes
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py ngp db extra opaque > build/font.inc
  python3 ../asl-common/tables.py sine > build/sine.inc
  python3 ../asl-common/tables.py rainbow444 > build/rainbow.inc
  asl -q -L -olist build/z80.lst -o build/z80.p ../asl-common/ngp-z80.asm
  p2bin -q build/z80.p build/z80.bin
  asl -q -i . -L -olist build/stress.lst -o build/stress.p stress.asm
  p2bin -q -r "\$200000-\$" build/stress.p build/stress.bin
  python3 ../asl-common/pad.py build/stress.bin out/ngpc.ngc 0x80000'
echo "out/ngpc.ngc"
