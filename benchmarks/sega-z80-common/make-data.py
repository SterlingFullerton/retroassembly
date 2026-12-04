#!/usr/bin/env python3
"""Makes the graphics, text and tables for the Master System, Game Gear and SG-1000 stress tests, as WLA-DX source.

A calm evening scene: a sky that shades towards the horizon, far hills, near hills with small flowers, and soft
lanterns floating over them. Everything is drawn here from numbers: no art from anywhere else.
Usage: make-data.py sms|gamegear|sg-1000 OUT.inc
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
ANIM_TILE = 16   # four tiles rewritten every frame: flowers
FONT_TILE = 32   # the first letter's tile; the space is a plain tile in the text bar's colour
SCENE_TILE = 48  # the hills' tiles, as many as the scene needs

# Where the hills are, in screen lines, for each pixel column of the 256-pixel-wide, repeating scene. The far hills
# never reach line 112 and the near hills always start below it, so lines above it can scroll at the far hills' pace
# and lines below at the near hills'
SPLIT_LINE = 112
FLOWER_ROW = 20  # rows from here down are all the near hills' darkest colour, and have flowers


def far_top(px):
    a = px * 2 * math.pi / 256
    return round(92 + 10 * math.sin(a + 0.5) + 6 * math.sin(3 * a + 1.2))


def near_top(px):
    a = px * 2 * math.pi / 256
    return round(128 + 8 * math.sin(2 * a + 2.0) + 5 * math.sin(5 * a))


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


def scene_pixel(px, line):
    """What the scene shows at a pixel: 'sky', ('far', depth) or ('near', depth), depth in lines below the top"""
    px &= 255
    if line < far_top(px):
        return 'sky'
    if line < near_top(px):
        return ('far', line - far_top(px))
    return ('near', line - near_top(px))


# --- Master System and Game Gear: the VDP's mode 4, 4 bits a pixel ---

def mode4_tile(pixel):
    """A tile from pixel(x, y) -> colour 0-15, as the VDP's four bitplanes a row"""
    out = []
    for y in range(8):
        for plane in range(4):
            out.append(sum(((pixel(x, y) >> plane) & 1) << (7 - x) for x in range(8)))
    return out


def mode4_colour(what):
    """Colour 0 is the sky, recoloured line by line; 2-5 the far hills, lighter at the top; 6-9 the near hills"""
    if what == 'sky':
        return 0
    kind, depth = what
    return (2 if kind == 'far' else 6) + min(3, depth // 6)


def flower(x, y, sway, colour):
    """A small flower on the near hills' colour: a stem that leans by sway, a head of colour"""
    stem_x = 3 + (sway if y < 4 else 0)
    if 1 <= y <= 3 and abs(x - stem_x) + abs(y - 2) <= 1:
        return colour
    if 3 < y <= 7 and x == 3 + (sway if y < 5 else 0):
        return 13
    return 9


def mode4_anim():
    """8 frames of the 4 flower tiles, swaying a pixel to each side and back"""
    frames = []
    for k in range(8):
        sway = [0, 0, 1, 1, 0, 0, -1, -1][k]
        for t in range(4):
            frames += mode4_tile(lambda x, y, sway=sway, t=t: flower(x, y, sway, 10 + t % 3))
    return frames


def mode4_font():
    tiles = []
    for char in CHARS:
        rows = glyph(char)
        tiles += mode4_tile(lambda x, y, rows=rows: 15 if (rows[y] >> (7 - x)) & 1 else 1)
    return tiles


def mode4_sprites():
    """Four 8 x 16 lanterns (the same), two tiles each: a soft oval, light in the middle"""
    tiles = []
    for image in range(4):
        for half in range(2):
            def pixel(x, y, half=half):
                dx, dy = 2 * x - 7, 2 * (y + half * 8) - 15
                d = dx * dx * 4 + dy * dy
                return 0 if d >= 170 else 1 + d * 14 // 170
            tiles += mode4_tile(pixel)
    return tiles


def sms_color(r, g, b):
    """r, g, b 0-15 as --BBGGRR, two bits each"""
    return ((b >> 2) << 4) | ((g >> 2) << 2) | (r >> 2)


def gg_color(r, g, b):
    """r, g, b 0-15 as two bytes: GGGGRRRR, ----BBBB"""
    return [(g << 4) | r, b]


def palette_rgb():
    """32 colours as r, g, b 0-15: the background's, then the sprites'. Soft, and close in brightness"""
    colors = [(2, 2, 5), (1, 1, 4)]
    colors += [(7, 6, 11), (6, 5, 10), (5, 5, 9), (5, 4, 8)]   # far hills, light to dark
    colors += [(3, 7, 5), (3, 6, 5), (2, 6, 4), (2, 5, 4)]     # near hills
    colors += [(10, 7, 9), (10, 9, 6), (7, 8, 11), (3, 8, 4)]  # flowers, stems
    colors += [(0, 0, 0), (12, 12, 14)]                        # unused, the text
    colors.append((0, 0, 0))  # sprite palette 0: see-through, and the border
    for i in range(15):  # the lanterns: warm light in the middle to a dimmer edge
        colors.append((11 - i * 4 // 14, 9 - i * 4 // 14, 6 - i * 2 // 14))
    return colors


def gradient_rgb(count):
    """A loop of sky colours for the line interrupt to set, one a line: dusk blue to a soft violet glow and back"""
    out = []
    for i in range(count):
        v = (1 - math.cos(i * 2 * math.pi / count)) / 2
        out.append((round(1 + 6 * v), round(1 + 4 * v), round(5 + 5 * v)))
    return out


def mode4_entry(tile, priority=False):
    return [tile & 0xFF, (tile >> 8) | (priority << 4)]


def mode4_scene():
    """The scene's tiles, shared where equal, and the tile each of its 32 x 24 cells uses"""
    tiles, index, cells = [], {}, {}
    for row in range(24):
        for column in range(32):
            if row >= FLOWER_ROW and column % 8 == 3:
                cells[(column, row)] = ANIM_TILE + (column // 8) % 4
                continue
            pixels = tuple(mode4_colour(scene_pixel(column * 8 + x, row * 8 + y)) for y in range(8) for x in range(8))
            if pixels not in index:
                index[pixels] = SCENE_TILE + len(tiles)
                tiles.append(pixels)
            cells[(column, row)] = index[pixels]
    assert SCENE_TILE + len(tiles) <= 256, len(tiles)
    data = []
    for pixels in tiles:
        data += mode4_tile(lambda x, y, pixels=pixels: pixels[y * 8 + x])
    return cells, data, len(tiles)


def mode4(console):
    gamegear = console == 'gamegear'
    if gamegear:
        # The Game Gear shows columns 6-25 and rows 3-20 of the Master System's screen
        text = text_rows(['RETROASSEMBLY GAME', 'GEAR STRESS TEST'], 20, 6, 3)
        stream_first, stream_rows = 20, 1   # the visible all-hill row: rewritten each frame with what it shows
    else:
        text = text_rows(['RETROASSEMBLY', 'MASTER SYSTEM STRESS TEST'], 31, 1, 0)
        stream_first, stream_rows = 20, 2   # rows 20 and 22
    cells, scene_tiles, scene_count = mode4_scene()
    names = []
    for y in range(24):
        for x in range(32):
            names += mode4_entry(text[(x, y)], priority=True) if (x, y) in text else mode4_entry(cells[(x, y)])
    # The stream rows: the flower rows as they are, four times, so rewriting them changes nothing on screen
    stream = []
    for variant in range(4):
        for x in range(32):
            stream += mode4_entry(cells[(x, 20)])

    rgb = palette_rgb()
    if gamegear:
        palette = sum((gg_color(*c) for c in rgb), [])
        gradient = sum((gg_color(*c) for c in gradient_rgb(128)), [])
    else:
        # The Master System has 2 bits a colour channel: its own choices, so the sky, far hills and near hills stay
        # apart and soft
        sms = {1: (0, 0, 1), 2: (1, 1, 2), 3: (1, 1, 2), 4: (1, 1, 2), 5: (1, 1, 2), 6: (0, 1, 1), 7: (0, 1, 1),
               8: (0, 1, 1), 9: (0, 1, 1), 10: (2, 1, 2), 11: (2, 2, 1), 12: (1, 1, 3), 13: (0, 2, 1), 15: (2, 2, 3)}
        palette = [(b << 4) | (g << 2) | r for r, g, b in (sms.get(i, (c[0] >> 2, c[1] >> 2, c[2] >> 2))
                                                             for i, c in enumerate(rgb))]
        gradient = []
        for i in range(256):
            v = (1 - math.cos(i * 2 * math.pi / 256)) / 2
            r, g, b = (0, 0, 1) if v < 0.33 else (0, 0, 2) if v < 0.7 else (0, 1, 2)
            gradient.append((b << 4) | (g << 2) | r)

    out = [
        f'.DEFINE STREAM_FIRST {stream_first}\n.DEFINE STREAM_ROWS {stream_rows}\n',
        f'.DEFINE SCENE_TILE {SCENE_TILE}\n.DEFINE SCENE_TILES {scene_count}\n.DEFINE SPLIT_LINE {SPLIT_LINE}\n',
        '.SECTION "Tables" ALIGN 256 FREE\n',
        db('Wave2', sine(2)), db('Calm', [0] * 256), db('Gradient', gradient),
        '.ENDS\n.SECTION "Data" FREE\n',
        db('Palette', palette), db('AnimFrames', mode4_anim()), db('FontTiles', mode4_font()),
        db('SpriteTiles', mode4_sprites()), db('SceneTiles', scene_tiles),
        db('NameTable', names), db('StreamRows', stream),
        '.ENDS\n',
    ]
    return ''.join(out)


# --- SG-1000: the TMS9918's Graphics II mode, 1 bit a pixel and two colours a row ---

SG_SKY, SG_FAR, SG_NEAR, SG_TEXT, SG_FLOWER = 1, 4, 1, 14, 10  # a night: black sky, dark blue far hills, black near hills


def sg_colour(what):
    return SG_SKY if what == 'sky' else SG_FAR if what[0] == 'far' else SG_NEAR


def sg1000():
    patterns, colors = [0] * 2048, [0] * 2048

    def put(index, rows, row_colors):
        patterns[index * 8:index * 8 + 8] = rows
        colors[index * 8:index * 8 + 8] = row_colors

    def tile_from(pixels):
        """Pattern and colours of a tile from 64 colours, at most two a row (the scene never needs more): the
        upper layer (sky above far hills, far hills above near) as the background, the lower as the set bits"""
        rows, row_colors = [], []
        order = [SG_SKY, SG_FAR, SG_NEAR]
        for y in range(8):
            row = pixels[y * 8:y * 8 + 8]
            used = sorted(set(row), key=order.index)
            bg, fg = used[0], used[-1]
            rows.append(sum((c == fg and fg != bg) << (7 - x) for x, c in enumerate(row)))
            row_colors.append((fg << 4) | bg)
        return rows, row_colors

    for i, char in enumerate(CHARS):
        put(FONT_TILE + i, glyph(char), [(SG_TEXT << 4) | SG_SKY] * 8)

    index, cells, count = {}, {}, 0
    for row in range(3, 24):
        for column in range(32):
            if row >= FLOWER_ROW and column % 8 == 3:
                cells[(column, row)] = ANIM_TILE + (column // 8) % 4
                continue
            pixels = tuple(sg_colour(scene_pixel(column * 8 + x, row * 8 + y)) for y in range(8) for x in range(8))
            if pixels not in index:
                index[pixels] = SCENE_TILE + count
                put(SCENE_TILE + count, *tile_from(pixels))
                count += 1
            cells[(column, row)] = index[pixels]
    assert SCENE_TILE + count <= 256, count

    def flower_rows(sway):
        return [sum((flower(x, y, sway, 1) == 1) << (7 - x) for x in range(8)) for y in range(8)]

    for t in range(4):  # rewritten every frame: these are the first frame's
        put(ANIM_TILE + t, flower_rows(0), [(SG_FLOWER << 4) | SG_NEAR] * 8)
    anim = []
    for k in range(8):
        sway = [0, 0, 1, 1, 0, 0, -1, -1][k]
        for t in range(4):
            anim += flower_rows(sway)

    sprites = []  # four 16 x 16 lanterns, round, in the order the VDP reads them: left half top, bottom, right half
    for image in range(4):
        for half in range(2):
            for y in range(16):
                sprites.append(sum(((2 * (half * 8 + x) - 15) ** 2 + (2 * y - 15) ** 2 < 150) << (7 - x)
                                   for x in range(8)))

    # Rows 3-23, each 32 tiles twice over so any 32 in a row can be sent from one place
    rows = []
    for row in range(3, 24):
        line = [cells[(x, row)] for x in range(32)]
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
