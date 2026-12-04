#!/bin/sh
# Builds the WonderSwan Color stress test into out/wonderswancolor.wsc (see ../README.md), with asl in the image ../asl-common/Dockerfile makes
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py ws4 db extra opaque > build/font.inc
  python3 ../asl-common/tables.py sine > build/sine.inc
  python3 ../asl-common/tables.py rainbow444rgb > build/rainbow.inc
  asl -q -i . -L -olist build/stress.lst -o build/stress.p stress.asm
  p2bin -q -l 0xFF -r "\$0-\$FFFF" build/stress.p build/stress.bin
  python3 ../asl-common/wonderswan-rom.py build/stress.bin out/wonderswancolor.wsc'
echo "out/wonderswancolor.wsc"
