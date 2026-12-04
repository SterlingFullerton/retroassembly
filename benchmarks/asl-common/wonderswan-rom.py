#!/usr/bin/env python3
"""Makes a WonderSwan ROM from the program's 64 KB segment: wonderswan-rom.py SEGMENT OUT

The segment becomes the last 64 KB of a 128 KB ROM (the first half FFh), and the footer's checksum (the 16-bit sum of
every byte but the checksum's own two) is filled in."""
import sys

segment = open(sys.argv[1], 'rb').read()
if len(segment) != 0x10000:
    sys.exit('the segment is %d bytes, not 64 KB' % len(segment))
rom = bytearray(b'\xff' * 0x10000 + segment)
checksum = sum(rom[:-2]) & 0xFFFF
rom[-2] = checksum & 0xFF
rom[-1] = checksum >> 8
open(sys.argv[2], 'wb').write(rom)
