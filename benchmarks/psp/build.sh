#!/bin/sh
# Builds the PSP stress test into out/psp.iso, with the same program as out/EBOOT.PBP and out/stress.prx (see ../README.md)
set -e
cd "$(dirname "$0")"
docker build --platform linux/amd64 -q -t retroassembly-stress-psp . >/dev/null
docker run --rm --platform linux/amd64 -v "$PWD:/src" retroassembly-stress-psp sh -c 'make -s && ./make-iso.sh'
mkdir -p out
mv stress.iso out/psp.iso
mv EBOOT.PBP stress.prx out/
echo "out/psp.iso"
