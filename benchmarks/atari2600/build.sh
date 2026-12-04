#!/bin/sh
# Builds the Atari 2600 stress test into out/atari2600.a26 (see ../README.md)
set -e
cd "$(dirname "$0")"
. ../6502-common/toolchain.sh
mkdir -p build out
run python3 mktables.py build/tables.s
run ca65 -I ../6502-common -I build -o build/stress.o stress.s
run ld65 -C atari2600.cfg -o out/atari2600.a26 build/stress.o
echo "out/atari2600.a26"
