#!/bin/sh
# Builds one of the Z80 consoles' stress tests, in the image this folder's Dockerfile makes: build.sh CONSOLE EXTENSION,
# run by that console's own build.sh. Output: ../CONSOLE/out/CONSOLE.EXTENSION
set -e
console=$1
extension=$2
cd "$(dirname "$0")/.."
docker build -q -t retroassembly-stress-sega-z80 sega-z80-common >/dev/null
docker run --rm -v "$PWD:/src" -w "/src/$console" retroassembly-stress-sega-z80 sh -c "
  set -e
  mkdir -p build out
  python3 ../sega-z80-common/make-data.py $console build/data.inc
  wla-z80 -o build/main.o main.asm
  printf '[objects]\nbuild/main.o\n' > build/linkfile
  wlalink -r build/linkfile out/$console.$extension"
echo "out/$console.$extension"
