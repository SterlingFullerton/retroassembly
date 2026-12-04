#!/usr/bin/env python3
"""Lookup tables for the stress tests, as assembler source.

    tables.py TABLE [DIRECTIVE]

TABLE is one of:
  sine        256 bytes, 128 + 127 sin(i / 256 turns)
  rainbow555  256 colours, a soft dusk blue drifting lighter and back, in 15-bit BGR (Game Boy Color, Neo Geo Pocket Color's 12-bit takes its own), as two
              256-byte tables: low bytes, then high bytes
  rainbow444  256 colours in 12-bit BGR (Neo Geo Pocket Color), as 256 little-endian words
  rainbow444rgb  the same in 12-bit RGB (WonderSwan Color)
  columns     the Virtual Boy's column table: 256 halfwords, each column's LED time, longer towards the screen's
              edges where the mirror moves slower (written with .hword)
DIRECTIVE is the assembler's byte directive (default db).
"""
import colorsys
import math
import sys


def rainbow(i):
    """Despite the name, a calm one: a dusk blue that drifts a little lighter and back over the table"""
    t = math.sin(2 * math.pi * i / 256)
    return 0.30 + 0.04 * t, 0.36 + 0.04 * t, 0.50 + 0.03 * t


def main():
    table = sys.argv[1]
    directive = sys.argv[2] if len(sys.argv) > 2 else 'db'
    data = []
    if table == 'sine':
        data = [round(128 + 127 * math.sin(2 * math.pi * i / 256)) for i in range(256)]
    elif table == 'rainbow555':
        words = []
        for i in range(256):
            r, g, b = rainbow(i)
            words.append(round(r * 31) | round(g * 31) << 5 | round(b * 31) << 10)
        data = [w & 0xFF for w in words] + [w >> 8 for w in words]
    elif table in ('rainbow444', 'rainbow444rgb'):
        for i in range(256):
            r, g, b = rainbow(i)
            if table == 'rainbow444rgb':
                r, b = b, r
            w = round(r * 15) | round(g * 15) << 4 | round(b * 15) << 8
            data += [w & 0xFF, w >> 8]
    elif table == 'columns':
        # Entries run from the screen's edge (0) to its middle; times fall from 0xFE to 0xE0 across the first 96
        values = [max(0xE0, 0xFE - (i * 30) // 96) for i in range(256)]
        for start in range(0, 256, 16):
            print('\t%s %s' % (directive, ','.join(str(v) for v in values[start:start + 16])))
        return
    else:
        sys.exit('unknown table ' + table)
    for start in range(0, len(data), 16):
        print('\t%s %s' % (directive, ','.join(str(b) for b in data[start:start + 16])))


main()
