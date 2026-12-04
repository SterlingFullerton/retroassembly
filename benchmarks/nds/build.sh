#!/bin/sh
# Builds the DS stress test into out/nds.nds (see ../README.md)
set -e
cd "$(dirname "$0")"
docker build -q -t retroassembly-stress-arm . >/dev/null
docker run --rm -v "$PWD:/src" retroassembly-stress-arm sh -c 'make -s'
mkdir -p out
mv stress.nds out/nds.nds
echo "out/nds.nds"
