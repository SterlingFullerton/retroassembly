"""Makes an N64 ROM an emulator boots without running libdragon's IPL3: a header, our boot code (ipl3.S), and the
libdragon program as one flat image, which the boot code copies to the start of memory and runs.

    python3 make-rom.py build/stress.elf stress.z64 "TITLE"

Run where the libdragon toolchain is (see ../Dockerfile)."""
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

elf, rom, title = sys.argv[1], sys.argv[2], sys.argv[3]
here = Path(__file__).parent
memsize = 0x400000


def symbol(name):
    for line in subprocess.check_output(['mips64-elf-nm', elf], text=True).splitlines():
        parts = line.split()
        if len(parts) == 3 and parts[2] == name:
            return int(parts[0], 16)
    raise SystemExit(f'{name} not found in {elf}')


with tempfile.TemporaryDirectory() as work:
    image = Path(work, 'image.bin')
    subprocess.check_call(['mips64-elf-objcopy', '-O', 'binary', elf, str(image)])
    program = image.read_bytes()
    entry = symbol('_start')
    defines = {
        'BSS_END': symbol('__bss_end'),
        'BSS_START': symbol('__bss_start'),
        'ENTRY': entry,
        'IMAGE_SIZE': (len(program) + 7) & ~7,
        'MEMSIZE': memsize,
    }
    obj, raw = Path(work, 'ipl3.o'), Path(work, 'ipl3.bin')
    subprocess.check_call(
        ['mips64-elf-gcc', '-c', '-march=vr4300', '-mabi=32', '-o', str(obj), str(here / 'ipl3.S')]
        + [f'-D{name}={value:#x}' for name, value in defines.items()]
    )
    subprocess.check_call(['mips64-elf-objcopy', '-O', 'binary', '-j', '.text', str(obj), str(raw)])
    boot = raw.read_bytes()
    if len(boot) > 0x1000 - 0x40:
        raise SystemExit('boot code too large')

header = bytearray(0x40)
struct.pack_into('>IIII', header, 0, 0x80371240, 0x0000000F, entry, 0x0000144C)
header[0x20:0x34] = title.encode('ascii')[:20].ljust(20, b' ')
header[0x3B:0x40] = b'NRAE\x00'
out = bytes(header) + boot.ljust(0x1000 - 0x40, b'\0') + program.ljust(defines['IMAGE_SIZE'], b'\0')
# A whole megabyte at least, as cartridges came
out = out.ljust(max(0x100000, (len(out) + 0xFFFF) & ~0xFFFF), b'\xff')
Path(rom).write_bytes(out)
print(f'{rom}: {len(out)} bytes, program {len(program)} bytes at {entry:#x}')
