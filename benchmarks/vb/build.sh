#!/bin/sh
# Builds the Virtual Boy stress test into out/vb.vb (see ../README.md): GNU as and ld for the V810, in the image
# Dockerfile makes, and Python for the font and tables, in the image ../asl-common/Dockerfile makes
set -e
cd "$(dirname "$0")"
. ../asl-common/tools.sh
run '
  mkdir -p build out
  python3 ../asl-common/font.py vb .byte extra opaque > build/font.inc
  python3 ../asl-common/tables.py sine .byte > build/sine.inc
  python3 ../asl-common/tables.py columns .hword > build/columns.inc'
docker build -q -t retroassembly-stress-vb . >/dev/null
docker run --rm -v "$PWD:/src" -w /src retroassembly-stress-vb sh -c 'set -e
  v810-as -o build/stress.o stress.s
  v810-ld -Ttext=0x07000000 -e _start -o build/stress.elf build/stress.o
  v810-objcopy -O binary build/stress.elf out/vb.vb'
echo "out/vb.vb"
