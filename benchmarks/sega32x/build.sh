#!/bin/sh
# Builds the 32X stress test into out/sega32x.32x (see ../README.md): the SH-2s' program first, then the 68000's,
# which carries it
set -e
cd "$(dirname "$0")"
docker build -q -t retroassembly-stress-sega32x . >/dev/null
docker run --rm -v "$PWD:/src" retroassembly-stress-sega32x sh -c '
  set -e
  mkdir -p build out
  FLAGS="-O2 -ffreestanding -nostdlib -fno-builtin -Wall"
  sh-elf-gcc -m2 -mb $FLAGS -T sh2/sh2.ld -o build/sh2.elf sh2/crt0.s sh2/main.c -lgcc
  sh-elf-objcopy -O binary build/sh2.elf build/sh2.bin
  m68k-elf-gcc -m68000 $FLAGS -fomit-frame-pointer -T md/md.ld -o build/md.elf md/crt0.s md/main.c -lgcc
  m68k-elf-objcopy -O binary build/md.elf build/md.bin
  # Pad to a whole number of 128 KB, the size a cartridge comes in
  python3 -c "import sys; d = open(\"build/md.bin\", \"rb\").read(); open(\"out/sega32x.32x\", \"wb\").write(d + b\"\\xff\" * (-len(d) % 0x20000))"'
echo "out/sega32x.32x"
