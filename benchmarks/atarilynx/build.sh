#!/bin/sh
# Builds the Atari Lynx stress test into out/atarilynx.lnx (see ../README.md).
# It needs the console's boot ROM (lynxboot.img) to run, which isn't part of this.
# The cartridge's first block (the encrypted loader the boot ROM decrypts), its directory
# and the start-up code come from cc65's Lynx library (lynx.lib, zlib licence).
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 ../6502-common/mkfont.py build/font.s
run ca65 --cpu 65C02 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C lynx.cfg -o out/atarilynx.lnx build/stress.o lynx.lib
echo "out/atarilynx.lnx"
