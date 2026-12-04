#!/bin/sh
# Builds the Famicom Disk System stress test into out/fds.fds (see ../README.md).
# It needs the console's BIOS (disksys.rom) to run, which isn't part of this.
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C fds.cfg build/stress.o
run python3 mkdisk.py out/fds.fds
echo "out/fds.fds"
