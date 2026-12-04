#!/usr/bin/env python3
"""Writes the Famicom Disk System stress test's disk image (.fds, fwNES header, one side).

    mkdisk.py OUT.fds

Files, all boot files (loaded by the BIOS at power on, in this order):
  0  CHR    build/chr.bin to PPU $0000
  1  PRG    build/prg.bin to $6000
  2  DMC    build/dmc.bin to $C000 (the DMC sample)
  3  VEC    build/vec.bin to $DFF6 (NMI 1-3, reset, IRQ)
  4  NMI    one byte, $90, to $2000 (PPUCTRL): turns on NMI, so the BIOS's next NMI goes to
            the game (NMI vector 3) while it is still loading file 5. This is how disks
            skip the BIOS's license screen check, so the disk carries no license text.
  5  PAD    4 KB of zeros to $8000, loading while that NMI arrives
"""
import sys
from pathlib import Path

SIDE = 65500


def read(name):
    return Path("build", name).read_bytes()


files = [
    ("STRESCHR", 0x0000, 1, read("chr.bin")),
    ("STRESPRG", 0x6000, 0, read("prg.bin")),
    ("STRESDMC", 0xC000, 0, read("dmc.bin")),
    ("STRESVEC", 0xDFF6, 0, read("vec.bin")),
    ("STRESNMI", 0x2000, 0, bytes([0x90])),
    ("STRESPAD", 0x8000, 0, bytes(4096)),
]

info = bytearray()
info += b"\x01*NINTENDO-HVC*"
info += bytes([0x00])            # licensee
info += b"RAS"                   # game name
info += bytes([0x20, 0x00, 0x00, 0x00, 0x00, 0x00])  # type, version, side, disk, disk type, -
info += bytes([len(files) - 1])  # boot read file code: load files with ID <= this
info += b"\xff" * 5
info += bytes([0x61, 0x12, 0x04])  # manufacturing date (BCD, Showa era)
info += bytes([0x49, 0x61, 0x00, 0x00, 0x02])
info += bytes(5)
info += bytes([0x61, 0x12, 0x04])  # rewritten date
info += bytes([0x00, 0x80, 0x00, 0x00, 0x07, 0x00, 0x00, 0x00, 0x00])
assert len(info) == 56, len(info)

disk = bytearray(info)
disk += bytes([0x02, len(files)])
for number, (name, address, kind, data) in enumerate(files):
    assert len(name) == 8
    disk += bytes([0x03, number, number]) + name.encode()
    disk += address.to_bytes(2, "little") + len(data).to_bytes(2, "little") + bytes([kind])
    disk += bytes([0x04]) + data
assert len(disk) <= SIDE
disk += bytes(SIDE - len(disk))

Path(sys.argv[1]).write_bytes(b"FDS\x1a\x01" + bytes(11) + disk)
