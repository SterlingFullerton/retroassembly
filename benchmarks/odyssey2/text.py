#!/usr/bin/env python3
"""The Odyssey² stress test's title, as tables of the 8244's character registers (Y, X, character pointer, colour),
for asl. The 8244 draws characters from its own built-in set; these are that set's codes for the letters we use."""

CODES = {' ': 12, '2': 2, 'A': 32, 'B': 37, 'C': 35, 'D': 26, 'E': 18, 'F': 27, 'G': 28, 'H': 29, 'I': 22, 'J': 30,
         'K': 31, 'L': 14, 'M': 38, 'N': 45, 'O': 23, 'P': 15, 'Q': 24, 'R': 19, 'S': 25, 'T': 20, 'U': 21, 'V': 36,
         'W': 17, 'X': 34, 'Y': 44, 'Z': 33}
COLOUR = 7


def entry(y, x, ch):
    """A character's four registers: its pointer is its code * 8 less half its Y, nine bits, the top one in the
    colour byte"""
    pointer = (CODES[ch] * 8 - (y >> 1)) & 0x1FF
    return [y, x, pointer & 0xFF, (COLOUR << 1) | (pointer >> 8)]


def row(label, y, text):
    """Twelve single characters, the text centred and the rest out of sight (Y 0)"""
    x0 = 8 + (160 - 8 * len(text)) // 2
    data = []
    for i in range(12):
        data += entry(y, x0 + 8 * i, text[i]) if i < len(text) else entry(0, 0, ' ')
    print('%s:' % label)
    for i in range(0, len(data), 16):
        print('\tdb\t%s' % ', '.join(str(b) for b in data[i:i + 16]))


def quads(label, y, text):
    """The four quads, interleaved into one row of 16 characters 8 pixels apart (a quad's own four are 16 apart)"""
    slots = (' ' + text).ljust(16)
    x0 = 8 + (160 - 8 * 16) // 2 - 4
    data = []
    for q in range(4):
        start = (q & 1) + 8 * (q >> 1)
        for i in range(4):
            data += entry(y, x0 + 8 * start, slots[start + 2 * i])
    print('%s:' % label)
    for i in range(0, len(data), 16):
        print('\tdb\t%s' % ', '.join(str(b) for b in data[i:i + 16]))


quads('TitleQuads', 16, 'RETROASSEMBLY')
row('TitleRowA', 34, 'ODYSSEY2')
row('TitleRowB', 220, 'STRESS TEST')
