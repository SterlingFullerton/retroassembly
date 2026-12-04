#!/bin/sh
# Builds the PS1 stress test into out/psx.chd, a CD image, and psx.exe beside it, the same program as a bare PS-EXE (see
# ../README.md). PSn00bSDK's release is for x86-64 Linux only, so its image runs as amd64
set -e
cd "$(dirname "$0")"
docker build -q --platform linux/amd64 -t retroassembly-stress-psx . >/dev/null
docker run --rm --platform linux/amd64 -v "$PWD:/src" retroassembly-stress-psx sh -c '
  cmake --preset default . >/dev/null && cmake --build build >/dev/null \
  && chdman createcd -f -i build/stress.cue -o build/stress.chd >/dev/null 2>&1'
mkdir -p out
cp build/stress.chd out/psx.chd
cp build/stress.exe psx.exe
echo "out/psx.chd"
echo "psx.exe (the bare program, kept beside the build)"
