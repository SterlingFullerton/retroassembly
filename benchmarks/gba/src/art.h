// The stress tests' pictures, drawn in code, in calm, soft colours: a dusk sky with faint stars, a floor of large,
// gently shaded squares, clouds, softly shaded sprites, and a dark bar behind the title. The DS and GBA tests share this file (benchmarks/nds/src/art.h and benchmarks/gba/src/art.h
// are the same); both consoles store tiles, maps and colours the same way
#ifndef ART_H
#define ART_H

#define ART_RGB(r, g, b) ((r) | ((g) << 5) | ((b) << 10))

// Tiles, sixteen colours each, eight 32-bit rows of eight 4-bit pixels
enum {
    TILE_CLEAR,
    TILE_SKY,
    TILE_STAR,
    TILE_BRIGHT_STAR,
    TILE_FAINT_STAR,
    TILE_FLOOR_DARK,
    TILE_FLOOR_LIGHT,
    TILE_HORIZON,
    // A cloud of 32 by 16 pixels: four tiles across, two down
    TILE_CLOUD,
    ART_TILES = TILE_CLOUD + 8,
};

// Colours: in the sky's palette, colour 1 is the sky itself, changed line by line for a gradient
#define SKY_STAR 2
#define SKY_BRIGHT 3
#define SKY_FAINT 4

static inline int artInCloud(int x, int y) {
    static const signed char puffs[4][3] = {{8, 10, 6}, {15, 7, 7}, {23, 9, 6}, {16, 11, 6}};
    if (y > 15) return 0;
    for (int i = 0; i < 4; i++) {
        int dx = x - puffs[i][0], dy = y - puffs[i][1];
        if (dx * dx + dy * dy <= puffs[i][2] * puffs[i][2]) return 1;
    }
    return 0;
}

static void artTiles(u32 *tiles) {
    for (int tile = 0; tile < ART_TILES; tile++) {
        for (int y = 0; y < 8; y++) {
            u32 row = 0;
            for (int x = 0; x < 8; x++) {
                int colour = 0;
                switch (tile) {
                case TILE_SKY: colour = 1; break;
                case TILE_STAR: colour = (x == 3 && y == 4) ? SKY_STAR : 1; break;
                case TILE_BRIGHT_STAR:
                    colour = (x == 5 && y == 2) ? SKY_BRIGHT : ((x == 5 && (y == 1 || y == 3)) || (y == 2 && (x == 4 || x == 6))) ? SKY_FAINT : 1;
                    break;
                case TILE_FAINT_STAR: colour = (x == 1 && y == 6) ? SKY_FAINT : 1; break;
                case TILE_FLOOR_DARK: colour = 1; break;
                case TILE_FLOOR_LIGHT: colour = 2; break;
                case TILE_HORIZON: colour = y < 2 ? 3 : 1; break;
                default: {
                    // Cloud: white on top, shaded underneath
                    int cx = ((tile - TILE_CLOUD) & 3) * 8 + x, cy = ((tile - TILE_CLOUD) >> 2) * 8 + y;
                    if (artInCloud(cx, cy)) colour = cy < 9 ? 1 : cy < 13 ? 2 : 3;
                }
                }
                row |= (u32)colour << (x * 4);
            }
            tiles[tile * 8 + y] = row;
        }
    }
}

// A 512 by 256 pixel map is two 32 by 32 blocks side by side
static inline int artCell(int column, int row) { return (column >= 32 ? 1024 : 0) + row * 32 + (column & 31); }

static void artSkyMap(u16 *map, int palette) {
    for (int row = 0; row < 32; row++) {
        for (int column = 0; column < 64; column++) {
            u32 hash = (u32)(column * 73 + row * 151 + 7) * 2654435761u >> 24;
            int tile = hash < 10 ? TILE_STAR : hash < 14 ? TILE_BRIGHT_STAR : hash < 26 ? TILE_FAINT_STAR : TILE_SKY;
            map[artCell(column, row)] = tile | (palette << 12);
        }
    }
}

static void artFloorMap(u16 *map, int palette, int horizonRow) {
    for (int row = 0; row < 32; row++) {
        for (int column = 0; column < 64; column++) {
            int tile = row < horizonRow   ? TILE_CLEAR
                       : row == horizonRow ? TILE_HORIZON
                       : (((column >> 2) + ((row - horizonRow - 1) >> 2)) & 1) ? TILE_FLOOR_LIGHT
                                                                              : TILE_FLOOR_DARK;
            map[artCell(column, row)] = tile | (palette << 12);
        }
    }
}

// Clouds scattered between two rows of tiles
static void artCloudMap(u16 *map, int palette, int firstRow, int lastRow) {
    static const unsigned char clouds[6][2] = {{1, 0}, {12, 3}, {22, 1}, {34, 4}, {44, 0}, {54, 2}};
    for (int i = 0; i < 64 * 32; i++) map[i] = TILE_CLEAR;
    int rows = lastRow - firstRow - 1;
    for (int i = 0; i < 6; i++) {
        int column = clouds[i][0], row = firstRow + clouds[i][1] % rows;
        for (int tile = 0; tile < 8; tile++) {
            map[artCell(column + (tile & 3), row + (tile >> 2))] = (TILE_CLOUD + tile) | (palette << 12);
        }
    }
}

static void artPalettes(u16 *colours, int sky, int floor, int cloud) {
    // Soft: stars only a little brighter than the sky, the floor's squares close in brightness, pale grey clouds
    colours[sky * 16 + SKY_STAR] = ART_RGB(17, 17, 21);
    colours[sky * 16 + SKY_BRIGHT] = ART_RGB(18, 17, 19);
    colours[sky * 16 + SKY_FAINT] = ART_RGB(14, 14, 19);
    colours[floor * 16 + 1] = ART_RGB(10, 12, 15);
    colours[floor * 16 + 2] = ART_RGB(11, 13, 16);
    colours[floor * 16 + 3] = ART_RGB(14, 13, 16);
    colours[cloud * 16 + 1] = ART_RGB(20, 21, 24);
    colours[cloud * 16 + 2] = ART_RGB(18, 19, 23);
    colours[cloud * 16 + 3] = ART_RGB(16, 17, 21);
}

// The sky's colour on each line: a muted dusk blue at the top, warming gently towards the horizon
static u16 artSkyColour(int line, int horizon) {
    if (line > horizon) line = horizon;
    return ART_RGB(9 + 6 * line / horizon, 10 + 3 * line / horizon, 15 + 1 * line / horizon);
}

// A shaded sprite, size by size pixels (16 or 32), four bits a pixel, in tiles of 8 by 8 written 16 bits at a time
// as VRAM needs. Each shape fits in a circle inside its square, so it can turn without being cut off
static void artSprite(u16 *pixels, int shape, int size) {
    int r = size / 2 - 1, r2max = r * r, tilesAcross = size / 8;
    for (int y = 0; y < size; y++) {
        for (int x = 0; x < size; x += 4) {
            u16 four = 0;
            for (int i = 0; i < 4; i++) {
                int px = 2 * (x + i) - size + 1, py = 2 * y - size + 1;
                // Distances in half pixels from the centre, so the shapes are symmetrical
                int ax = px < 0 ? -px : px, ay = py < 0 ? -py : py, d2 = (px * px + py * py) / 4;
                int square = r * 7 / 10, inner = r2max / 3;
                int shade = -1;
                if (shape == 0 && d2 < r2max) shade = d2 * 14 / r2max;
                if (shape == 1 && (ax + ay) / 2 < r) shade = (ax + ay) * 7 / r;
                if (shape == 2 && ax / 2 < square && ay / 2 < square) shade = (ax > ay ? ax : ay) * 7 / square;
                if (shape == 3 && d2 < r2max && d2 >= inner) {
                    int middle = (r2max + inner) / 2, off = d2 < middle ? middle - d2 : d2 - middle;
                    shade = off * 14 / (middle - inner + 1);
                }
                if (shade > 14) shade = 14;
                if (shade >= 0) four |= (1 + shade) << (i * 4);
            }
            int tile = (y >> 3) * tilesAcross + (x >> 3);
            pixels[tile * 16 + (y & 7) * 2 + ((x & 7) >> 2)] = four;
        }
    }
}

// Four soft pastel palettes, each a little lighter in the middle of a sprite than at its edge: peach, sage, lilac and
// sky
static void artSpritePalettes(u16 *colours) {
    static const unsigned char ends[4][6] = {
        {25, 21, 18, 19, 16, 14}, {19, 23, 19, 14, 18, 15}, {22, 20, 25, 17, 15, 20}, {19, 22, 26, 14, 17, 21},
    };
    for (int palette = 0; palette < 4; palette++) {
        const unsigned char *e = ends[palette];
        for (int colour = 1; colour < 16; colour++) {
            int t = colour - 1;
            colours[palette * 16 + colour] =
                ART_RGB(e[0] + (e[3] - e[0]) * t / 14, e[1] + (e[4] - e[1]) * t / 14, e[2] + (e[5] - e[2]) * t / 14);
        }
    }
}

// Puts a dark bar behind the console's title on textRow, the row above and the row below, so it reads over anything:
// fills the font's glyphs' empty pixels with a dark colour, and the bar's empty cells with an empty glyph so filled.
// map is the console's 32-wide map, font its 256 tiles, colours its palette memory
static void artTitleBar(u16 *map, u32 *font, u16 *colours, int textRow) {
    u16 blank = map[(textRow + 8) * 32 + 31];
    int glyph = -1, palette = 0, ink = 1;
    for (int column = 0; column < 32 && glyph < 0; column++) {
        u16 entry = map[textRow * 32 + column];
        if (entry != blank) {
            glyph = entry & 0x3FF;
            palette = entry >> 12;
        }
    }
    if (glyph < 0) return;
    for (int i = 0; i < 64; i++) {
        int pixel = (font[glyph * 8 + i / 8] >> ((i & 7) * 4)) & 15;
        if (pixel) ink = pixel;
    }
    int dark = ink == 14 ? 13 : 14, blankTile = blank & 0x3FF, barTile = -1;
    for (int tile = 1; tile < 256 && barTile < 0; tile++) {
        if (tile == blankTile) continue;
        u32 any = 0;
        for (int row = 0; row < 8; row++) any |= font[tile * 8 + row];
        if (!any) barTile = tile;
    }
    for (int tile = 0; tile < 256; tile++) {
        if (tile == blankTile) continue;
        for (int row = 0; row < 8; row++) {
            u32 pixels = font[tile * 8 + row];
            for (int x = 0; x < 8; x++) {
                if (!((pixels >> (x * 4)) & 15)) pixels |= (u32)dark << (x * 4);
            }
            font[tile * 8 + row] = pixels;
        }
    }
    if (barTile >= 0) {
        for (int row = textRow - 1; row <= textRow + 1; row++) {
            if (row < 0) continue;
            for (int column = 0; column < 32; column++) {
                // Spaces in the title are the blank glyph too, perhaps with another palette
                if ((map[row * 32 + column] & 0x3FF) == blankTile) map[row * 32 + column] = barTile | (palette << 12);
            }
        }
    }
    colours[palette * 16 + dark] = ART_RGB(5, 6, 9);
}

#endif
