#!/usr/bin/env python3
"""Writes the SNES internal header's checksum and its complement (LoROM, header at $7FC0)."""
import sys

path = sys.argv[1]
rom = bytearray(open(path, "rb").read())
rom[0x7FDC:0x7FE0] = b"\xff\xff\x00\x00"
total = sum(rom) & 0xFFFF
rom[0x7FDC:0x7FDE] = (total ^ 0xFFFF).to_bytes(2, "little")
rom[0x7FDE:0x7FE0] = total.to_bytes(2, "little")
open(path, "wb").write(rom)
