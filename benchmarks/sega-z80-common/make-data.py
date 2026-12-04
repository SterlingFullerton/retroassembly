#!/usr/bin/env python3
"""Makes the graphics, text and tables for the Master System, Game Gear and SG-1000 stress tests, as WLA-DX source.

Everything is drawn here from numbers: no art from anywhere else. Usage: make-data.py sms|gamegear|sg-1000 OUT.inc
"""
import math
import sys

# Our own 5 x 7 letters, only those the three names need
FONT = {
    ' ': ['.....'] * 7,
    'A': ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    'B': ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    'E': ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    'G': ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
    'L': ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    'M': ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
    'O': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    'R': ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    'S': ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    'T': ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    'Y': ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
}
CHARS = ' ABEGLMORSTY01-'
FONT_TILE = 32  # the first letter's tile; the space is a plain tile in the text bar's colour
ANIM_TILE = 16  # four tiles rewritten every frame


def glyph(char):
    """8 rows of 8 bits, the letter one pixel in from the left"""
    return [int('0' + row.replace('#', '1').replace('.', '0') + '00', 2) for row in FONT[char]] + [0]


def db(label, values, per_line=16):
    lines = [f'{label}:'] if label else []
    for i in range(0, len(values), per_line):
        lines.append('  .DB ' + ', '.join(f'${v & 0xFF:02X}' for v in values[i:i + per_line]))
    return '\n'.join(lines) + '\n'


def sine(amplitude):
    return [round(math.sin(i * 2 * math.pi / 256) * amplitude) for i in range(256)]


# --- Master System and Game Gear: the VDP's mode 4, 4 bits a pixel ---

def mode4_tile(pixel):
    """A tile from pixel(x, y) -> colour 0-15, as the VDP's four bitplanes a row"""
    out = []
    for y in range(8):
        for plane in range(4):
            out.append(sum(((pixel(x, y) >> plane) & 1) << (7 - x) for x in range(8)))
    return out


def diamond(x, y):
    """How far a pixel is from the middle of its tile, in steps of a diamond: 0 to 6"""
    return (3 - x if x < 4 else x - 4) + (3 - y if y < 4 else y - 4)


# Background colours 2-13 come in three ramps of four: teal, gold, violet
RAMPS = [2, 6, 10]


def mode4_tiles():
    """Background tiles, colour 0 between their shapes, which the line interrupt recolours on every line.
    0-2: diamond outlines, one a ramp; 3-5: small solid diamonds; 6: empty"""
    tiles = []
    for ramp in RAMPS:
        tiles += mode4_tile(lambda x, y, ramp=ramp: ramp + 1 if diamond(x, y) == 3 else 0)
    for ramp in RAMPS:
        tiles += mode4_tile(lambda x, y, ramp=ramp: ramp + 3 - diamond(x, y) if diamond(x, y) <= 1 else 0)
    tiles += mode4_tile(lambda x, y: 0)
    return tiles + [0] * 32 * 9


def mode4_anim():
    """8 frames of the 4 tiles rewritten every frame: a diamond outline that grows and shrinks, in each ramp"""
    frames = []
    for k in range(8):
        size = [0, 1, 2, 3, 3, 2, 1, 0][k]
        for t in range(4):
            ramp = RAMPS[t % 3]
            frames += mode4_tile(lambda x, y, ramp=ramp, size=size: ramp + 3 if diamond(x, y) == size else 0)
    return frames


def mode4_font():
    tiles = []
    for char in CHARS:
        rows = glyph(char)
        tiles += mode4_tile(lambda x, y, rows=rows: 15 if (rows[y] >> (7 - x)) & 1 else 1)
    return tiles


def mode4_sprites():
    """Four 8 x 16 capsules (the same, for now), two tiles each, light in the middle"""
    tiles = []
    for image in range(4):
        for half in range(2):
            def pixel(x, y, half=half, image=image):
                dx, dy = 2 * x - 7, 2 * (y + half * 8) - 15
                d = dx * dx * 4 + dy * dy
                return 0 if d >= 240 else 1 + d * 14 // 240
            tiles += mode4_tile(pixel)
    return tiles


def sms_color(r, g, b):
    """r, g, b 0-3 as --BBGGRR"""
    return (b << 4) | (g << 2) | r


def gg_color(r, g, b):
    """r, g, b 0-15 as two bytes: GGGGRRRR, ----BBBB"""
    return [(g << 4) | r, b]


def palette_rgb():
    """32 colours as r, g, b 0-15: the background's, then the sprites'"""
    colors = [(0, 0, 0), (0, 0, 5)]
    for r, g, b in [(0, 15, 12), (15, 12, 0), (12, 6, 15)]:  # each ramp from bright to dim
        colors += [(r * k // 15, g * k // 15, b * k // 15) for k in (15, 11, 8, 5)]
    colors += [(0, 0, 0), (15, 15, 15)]
    colors.append((0, 0, 0))  # sprite palette 0: see-through, and the border
    for i in range(15):  # light at the middle of a sprite to dark at its edge
        colors.append((15, max(0, 15 - i), max(0, 10 - i * 2)))
    return colors


def gradient_rgb(count):
    """A loop of colours for the line interrupt to set, one a line"""
    out = []
    for i in range(count):
        a = i * 2 * math.pi / count
        out.append((round(2 + 2 * math.sin(a)), 0, round(9 + 5 * math.cos(a))))
    return out


def text_rows(lines, width, left, top):
    """Name table cells for the text: {(column, row): tile}"""
    cells = {}
    for n, text in enumerate(lines):
        start = left + (width - len(text)) // 2
        for column in range(left, left + width):
            cells[(column, top + n)] = FONT_TILE
        for i, char in enumerate(text):
            cells[(start + i, top + n)] = FONT_TILE + CHARS.index(char)
    return cells


def mode4_entry(tile, hflip=False, vflip=False, sprite_palette=False, priority=False):
    return [tile & 0xFF, (tile >> 8) | (hflip << 1) | (vflip << 2) | (sprite_palette << 3) | (priority << 4)]


def mode4_background(x, y, variant=0):
    """A lattice: pulsing diamonds every fourth tile, outlines and solid diamonds between, a ramp a row"""
    if (x + y) % 2:
        return mode4_entry(6)
    if x % 4 == 0 and y % 2 == 0:
        return mode4_entry(ANIM_TILE + (x // 4 + y // 2) % 4)
    return mode4_entry((y // 2 + variant) % 3 + (3 if variant & 1 else 0))


def mode4(console):
    gamegear = console == 'gamegear'
    if gamegear:
        # The Game Gear shows columns 6-25 and rows 3-20 of the Master System's screen
        cells = text_rows(['RETROASSEMBLY', 'GAME GEAR', 'STRESS TEST'], 20, 6, 4)
        stream_first, stream_rows = 8, 6  # even rows 8-18
    else:
        cells = text_rows(['RETROASSEMBLY', 'MASTER SYSTEM STRESS TEST'], 31, 1, 0)
        stream_first, stream_rows = 4, 10  # even rows 4-22
    names = []
    for y in range(24):
        for x in range(32):
            names += mode4_entry(cells[(x, y)], priority=True) if (x, y) in cells else mode4_background(x, y)
    stream = []
    for variant in range(1, 5):
        for x in range(32):
            stream += mode4_background(x, 0, variant)  # for even rows

    rgb = palette_rgb()
    if gamegear:
        palette = sum((gg_color(*c) for c in rgb), [])
        gradient = sum((gg_color(*c) for c in gradient_rgb(128)), [])
    else:
        palette = [sms_color(r >> 2, g >> 2, b >> 2) for r, g, b in rgb]
        gradient = [sms_color(r >> 2, g >> 2, b >> 2) for r, g, b in gradient_rgb(256)]

    out = [
        f'.DEFINE STREAM_FIRST {stream_first}\n.DEFINE STREAM_ROWS {stream_rows}\n',
        '.SECTION "Tables" ALIGN 256 FREE\n',
        db('Wave8', sine(8)), db('Gradient', gradient),
        '.ENDS\n.SECTION "Data" FREE\n',
        db('Palette', palette), db('Tiles', mode4_tiles()), db('AnimFrames', mode4_anim()),
        db('FontTiles', mode4_font()), db('SpriteTiles', mode4_sprites()),
        db('NameTable', names), db('StreamRows', stream),
        '.ENDS\n',
    ]
    return ''.join(out)


# --- SG-1000: the TMS9918's Graphics II mode, 1 bit a pixel and two colours a row ---

def sg1000():
    patterns, colors = [0] * 2048, [0] * 2048

    def put(index, rows, row_colors):
        patterns[index * 8:index * 8 + 8] = rows
        colors[index * 8:index * 8 + 8] = row_colors

    def shape(test):
        return [sum(bool(test(x, y)) << (7 - x) for x in range(8)) for y in range(8)]

    # 0-2: diamond outlines in cyan, light yellow, magenta; 3-5: solid diamonds; 6: empty; all on black
    sg_colors = [7, 11, 13]
    for i, c in enumerate(sg_colors):
        put(i, shape(lambda x, y: diamond(x, y) == 3), [(c << 4) | 1] * 8)
        put(3 + i, shape(lambda x, y: diamond(x, y) <= 1), [(c << 4) | 1] * 8)
    put(6, [0] * 8, [(15 << 4) | 1] * 8)
    for t in range(4):  # rewritten every frame: these are the first frame's
        put(ANIM_TILE + t, shape(lambda x, y: diamond(x, y) == 0), [(sg_colors[t % 3] << 4) | 1] * 8)
    for i, char in enumerate(CHARS):
        put(FONT_TILE + i, glyph(char), [(15 << 4) | 4] * 8)

    anim = []
    for k in range(8):
        for t in range(4):
            size = [0, 1, 2, 3, 3, 2, 1, 0][k]
            anim += shape(lambda x, y, size=size: diamond(x, y) == size)

    sprites = []  # four 16 x 16 balls, in the order the VDP reads them: left half top, bottom, right half top, bottom
    for image in range(4):
        def bit(x, y, image=image):
            d = (2 * x - 15) ** 2 + (2 * y - 15) ** 2
            return d < 225 and not (image & 1 and 40 <= d < 110) and not (image & 2 and d < 40)
        for half in range(2):
            for y in range(16):
                sprites.append(sum(bit(half * 8 + x, y) << (7 - x) for x in range(8)))

    # Rows 3-23, each 32 tiles twice over so any 32 in a row can be sent from one place
    rows = []
    for row in range(21):
        line = [6 if x % 2 else ANIM_TILE + (x // 4 + row) % 4 if x % 4 == 0 else row % 3 + 3 * (row % 2)
                for x in range(32)]
        rows += line + line
    names = [0] * 96
    for (column, row), tile in text_rows(['RETROASSEMBLY', 'SG-1000 STRESS TEST'], 32, 0, 0).items():
        names[row * 32 + column] = tile
    for column in range(32):
        names[64 + column] = FONT_TILE

    return ''.join([
        '.SECTION "Tables" ALIGN 256 FREE\n', db('Wave8', sine(8)), '.ENDS\n',
        '.SECTION "Data" FREE\n',
        db('Patterns', patterns), db('Colors', colors), db('AnimPatterns', anim), db('SpritePatterns', sprites),
        db('RowTiles', rows), db('TopRows', names), '.ENDS\n',
    ])


def psg_tones():
    """The tune's notes as SN76489 tone values (3579545 / 32 / hertz), an octave apart on each channel"""
    scale = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25]
    out = []
    for channel, octave in enumerate([1, 0.5, 2]):
        for hz in scale:
            value = min(1023, round(3579545 / 32 / (hz * octave)))
            out += [value & 0xFF, value >> 8]
    return db('PsgTones', out)


if __name__ == '__main__':
    console, path = sys.argv[1], sys.argv[2]
    body = sg1000() if console == 'sg-1000' else mode4(console)
    with open(path, 'w') as f:
        f.write(f'; Made by sega-z80-common/make-data.py for {console}: do not edit\n')
        f.write(body)
        f.write('.SECTION "Sound data" FREE\n' + psg_tones() + '.ENDS\n')
