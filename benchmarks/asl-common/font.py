#!/usr/bin/env python3
"""Our own small fonts for the stress tests' titles, written out in each console's tile format.

    font.py FORMAT [DIRECTIVE] > font.inc

Glyphs cover ASCII 32 to 95 in order (a glyph's number is its character's code minus 32); those not drawn are blank.
FORMAT is one of:
  1bpp   8x8, a byte a row, left pixel in the top bit (TMS9918 patterns)
  gb     8x8, 2 bits a pixel in two planes, a byte of each a row (Game Boy, WonderSwan 2-bit), in colour 3
  ws4    8x8, 4 bits a pixel in four planes, a byte of each a row (WonderSwan Color 4-bit planar), in colour 3
  ngp    8x8, 2 bits a pixel, a little-endian word a row, left pixel in the top two bits (Neo Geo Pocket)
  vb     8x8, 2 bits a pixel, a little-endian word a row, left pixel in the bottom two bits (Virtual Boy)
  small  3x5, a byte a row (top three bits, left pixel at the top), five rows a glyph (Channel F)
DIRECTIVE is the assembler's byte directive (default db). Options after it:
  extra   eight more tiles follow the font (64 to 71): the background's bands and hills (64-67, 70-71), an 8x8 ball
          for sprites (68) and a blank tile (69)
  opaque  the font's background is colour 1, not 0 (transparent), for text over a moving layer
"""
import sys

# 5x7 glyphs, drawn for these tests
BIG = {
    'A': [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    'B': ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    'C': [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
    'D': ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    'E': ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    'F': ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
    'G': [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
    'H': ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    'I': [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
    'J': ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    'K': ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
    'L': ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    'M': ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
    'N': ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
    'O': [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    'P': ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    'Q': [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
    'R': ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    'S': [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    'T': ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    'U': ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    'V': ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
    'W': ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
    'X': ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
    'Y': ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
    'Z': ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
    '0': [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    '1': ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    '2': [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    '3': ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
    '4': ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    '5': ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    '6': [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
    '7': ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    '8': [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    '9': [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
    '-': [".....", ".....", ".....", "#####", ".....", ".....", "....."],
    '.': [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
    '/': ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
}

# 3x5 glyphs, for the Channel F's small screen
SMALL = {
    'A': [".#.", "#.#", "###", "#.#", "#.#"], 'B': ["##.", "#.#", "##.", "#.#", "##."],
    'C': [".##", "#..", "#..", "#..", ".##"], 'D': ["##.", "#.#", "#.#", "#.#", "##."],
    'E': ["###", "#..", "##.", "#..", "###"], 'F': ["###", "#..", "##.", "#..", "#.."],
    'G': [".##", "#..", "#.#", "#.#", ".##"], 'H': ["#.#", "#.#", "###", "#.#", "#.#"],
    'I': ["###", ".#.", ".#.", ".#.", "###"], 'J': ["..#", "..#", "..#", "#.#", ".#."],
    'K': ["#.#", "#.#", "##.", "#.#", "#.#"], 'L': ["#..", "#..", "#..", "#..", "###"],
    'M': ["#.#", "###", "###", "#.#", "#.#"], 'N': ["##.", "#.#", "#.#", "#.#", "#.#"],
    'O': [".#.", "#.#", "#.#", "#.#", ".#."], 'P': ["##.", "#.#", "##.", "#..", "#.."],
    'Q': [".#.", "#.#", "#.#", "##.", ".##"], 'R': ["##.", "#.#", "##.", "#.#", "#.#"],
    'S': [".##", "#..", ".#.", "..#", "##."], 'T': ["###", ".#.", ".#.", ".#.", ".#."],
    'U': ["#.#", "#.#", "#.#", "#.#", "###"], 'V': ["#.#", "#.#", "#.#", "#.#", ".#."],
    'W': ["#.#", "#.#", "###", "###", "#.#"], 'X': ["#.#", "#.#", ".#.", "#.#", "#.#"],
    'Y': ["#.#", "#.#", ".#.", ".#.", ".#."], 'Z': ["###", "..#", ".#.", "#..", "###"],
}


# Background tiles and a ball, in colours 0 to 3 (0 is transparent on sprites). The background is soft bands of
# colours 1 and 2 joined by gentle hills: solid 1, solid 2, a hill rising and falling (1 above 2), then (after the ball
# and a blank tile) the same hill with 2 above 1. See BAND_TILES for how the stress tests lay them out.
def hill(top, bottom, rising):
    rows = []
    for y in range(8):
        row = ''
        for x in range(8):
            edge = (6 - x // 2) if rising else (3 + x // 2)
            row += bottom if y >= edge else top
        rows.append(row)
    return rows


EXTRA = [
    ["11111111"] * 8,
    ["22222222"] * 8,
    hill('1', '2', True),
    hill('1', '2', False),
    ["00333300", "03111130", "31221113", "31211113", "31111113", "31111113", "03111130", "00333300"],
    ["00000000"] * 8,
    hill('2', '1', True),
    hill('2', '1', False),
]


def encode_pixels(fmt, pixels):
    """Encodes an 8x8 tile given as rows of colour digits"""
    out = []
    for line in pixels:
        values = [int(c) for c in line]
        if fmt == '1bpp':
            # One colour: the font's and the patterns' colours 2 and 3 set, 0 and 1 clear
            out.append(sum(0x80 >> x for x, v in enumerate(values) if v >= 2))
        elif fmt == 'gb':
            out += [sum(0x80 >> x for x, v in enumerate(values) if v & 1), sum(0x80 >> x for x, v in enumerate(values) if v & 2)]
        elif fmt == 'ws4':
            out += [sum(0x80 >> x for x, v in enumerate(values) if v & bit) for bit in (1, 2, 4, 8)]
        elif fmt in ('ngp', 'vb'):
            word = 0
            for x, v in enumerate(values):
                word |= v << ((7 - x) * 2 if fmt == 'ngp' else x * 2)
            out += [word & 0xFF, word >> 8]
        else:
            sys.exit('unknown format ' + fmt)
    return out


def rows8(ch):
    glyph = BIG.get(ch)
    rows = [0] * 8
    if glyph:
        for y, line in enumerate(glyph):
            for x, c in enumerate(line):
                if c == '#':
                    rows[y] |= 0x80 >> (x + 1)
    return rows


def encode(fmt, ch, opaque=False):
    if fmt == 'small':
        glyph = SMALL.get(ch, ["..."] * 5)
        return [sum(0x80 >> x for x, c in enumerate(line) if c == '#') for line in glyph]
    # The font in colour 3
    background = '1' if opaque else '0'
    return encode_pixels(fmt, [''.join('3' if r & (0x80 >> x) else background for x in range(8)) for r in rows8(ch)])


def main():
    fmt = sys.argv[1]
    directive = sys.argv[2] if len(sys.argv) > 2 else 'db'
    options = sys.argv[3:]
    print('; Generated by asl-common/font.py %s' % fmt if directive != '.byte' else '/* Generated by asl-common/font.py %s */' % fmt)
    for code in range(32, 96):
        data = encode(fmt, chr(code), 'opaque' in options)
        print('\t%s %s' % (directive, ','.join(str(b) for b in data)))
    if 'extra' in options:
        for pixels in EXTRA:
            print('\t%s %s' % (directive, ','.join(str(b) for b in encode_pixels(fmt, pixels))))


main()
