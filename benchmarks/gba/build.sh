#!/bin/sh
# Builds the GBA stress test into out/gba.gba (see ../README.md)
set -e
cd "$(dirname "$0")"
docker build -q -t retroassembly-stress-arm . >/dev/null
docker run --rm -v "$PWD:/src" retroassembly-stress-arm sh -c 'make -s'
mkdir -p out
mv stress.gba out/gba.gba
echo "out/gba.gba"
