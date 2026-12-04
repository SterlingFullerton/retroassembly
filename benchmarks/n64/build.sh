#!/bin/sh
# Builds the N64 stress test into out/n64.z64 (see ../README.md)
set -e
cd "$(dirname "$0")"
docker build -q -t retroassembly-stress-n64 . >/dev/null
docker run --rm -v "$PWD:/src" retroassembly-stress-n64 sh -c 'make -s && python3 boot/make-rom.py build/stress.elf stress.z64 "RA STRESS TEST"'
mkdir -p out
mv stress.z64 out/n64.z64
echo "out/n64.z64"
