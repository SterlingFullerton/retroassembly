// RetroAssembly's Genesis / Mega Drive stress test: a steady, heavy load for measuring how well a device runs Genesis
// games. Every frame it moves all 80 sprites, 20 to a line where they bunch up, scrolls both planes line by line,
// changes their vertical scroll and the backdrop colour on every line from the horizontal interrupt, streams new tiles
// to video memory by DMA, plays all six FM channels and the four PSG channels, and keeps the Z80 reading the 68000's
// ROM. The 68000 never waits: between frames it works out a spinning cloud of points. It runs the same every frame,
// forever, so any ten seconds of it say the same thing about the device
#include <genesis.h>

#define LINES 224
#define SPRITES 80

// Tiles in video memory
#define T_BG (TILE_USER_INDEX)
#define T_FG (T_BG + 16)
#define T_ANIM (T_FG + 16)
#define ANIM_TILES 64
#define T_STREAM (T_ANIM + ANIM_TILES)
#define STREAM_TILES 64
#define T_SPRITE (T_STREAM + STREAM_TILES)
#define T_SOLID (T_SPRITE + 32)
#define T_FONT (T_SOLID + 1)

#define COLOR(r, g, b) ((u16)(((b) << 9) | ((g) << 5) | ((r) << 1)))

static s16 sine[256];
// The animated tiles' four frames, made at the start, one sent each frame
static u32 animFrames[4][ANIM_TILES * 8];
static u32 streamTiles[2][STREAM_TILES * 8];
static s16 scrollA[LINES], scrollB[LINES];
// What the horizontal interrupt sets, line by line: both planes' vertical scroll (A in the high word) and the backdrop.
// A loop of 256 entries, twice over; each frame starts two further on
typedef struct {
    u32 vscroll;
    u16 backdrop;
    u16 unused; // 8 bytes an entry, as hint.s steps
} Raster;
static Raster raster[512];
extern const Raster *volatile rasterNext; // in hint.s, so link-time optimisation keeps one copy
// The planes' horizontal waves
static s16 waveA[512], waveB[512]; // twice over, so a line's run never wraps
static vu16 vblank;
static u16 frame;

// A rough sine, -128 to 128, from two parabolas
static void makeSine(void) {
    for (u16 i = 0; i < 128; i++) {
        s16 value = (s16)((4 * (s32)i * (128 - i)) >> 7);
        sine[i] = value;
        sine[i + 128] = -value;
    }
}

// The horizontal interrupt, in hint.s, sets each next line from the entry this points to
void hintRaster(void);

static void vint(void) {
    rasterNext = &raster[(frame * 2) & 255];
    vblank = 1;
}

static void makeTables(void) {
    for (u16 k = 0; k < 512; k++) {
        u16 a = (u16)(sine[k & 255] >> 5), b = (u16)(sine[(k * 2) & 255] >> 6);
        raster[k].vscroll = ((u32)a << 16) | b;
        // A smooth band of blues and purples that rolls down the screen
        u16 shade = (u16)((sine[k & 255] + 128) >> 5);
        if (shade > 7) shade = 7;
        raster[k].backdrop = COLOR(shade >> 2, 0, 1 + (shade >> 1));
    }
    for (u16 i = 0; i < 512; i++) {
        waveA[i] = sine[i & 255] >> 4;
        waveB[i] = sine[i & 255] >> 5;
    }
}

// A small loop for the Z80, as hand-assembled bytes: it reads the 68000's ROM through its bank window, 256 bytes at a
// time, adding them up, forever, as a sound driver streaming samples would
static const u8 z80Program[] = {
    0xF3,             // di
    0x31, 0x00, 0x20, // ld sp, 2000h
    0x21, 0x00, 0x80, // loop: ld hl, 8000h
    0x06, 0x00,       // ld b, 0
    0x7E,             // read: ld a, (hl)
    0x81,             // add a, c
    0x4F,             // ld c, a
    0x23,             // inc hl
    0x10, 0xFA,       // djnz read
    0x32, 0x00, 0x1F, // ld (1F00h), a
    0x18, 0xF0,       // jr loop
};

// YM2612 frequency numbers for a scale, in octave 4
static const u16 notes[8] = { 644, 723, 811, 859, 964, 1082, 1214, 1288 };
// The PSG's tone values for its arpeggio (3579545 / 32 / hertz), worked out once
static u16 psgTones[3][8];

static void ym(u16 channel, u8 reg, u8 value) {
    YM2612_writeReg(channel >= 3, reg + (channel % 3), value);
}

static void soundInit(void) {
    Z80_requestBus(TRUE);
    YM2612_writeReg(0, 0x22, 0x0B); // LFO on
    YM2612_writeReg(0, 0x27, 0x00); // channel 3 in normal mode
    YM2612_writeReg(0, 0x2B, 0x00); // DAC off: channel 6 plays FM
    for (u16 channel = 0; channel < 6; channel++) {
        for (u16 op = 0; op < 4; op++) {
            // Algorithm 4: operators 2 and 4 (register offsets 8 and 12) are heard, 1 and 3 modulate them
            bool carrier = op >= 2;
            ym(channel, 0x30 + op * 4, (u8)(op == 0 ? 1 + channel % 4 : 1));
            ym(channel, 0x40 + op * 4, carrier ? 0x18 : 0x22);
            ym(channel, 0x50 + op * 4, 0x1F);
            ym(channel, 0x60 + op * 4, 0x08);
            ym(channel, 0x70 + op * 4, 0x04);
            ym(channel, 0x80 + op * 4, 0x2F);
            ym(channel, 0x90 + op * 4, 0x00);
        }
        ym(channel, 0xB0, 0x34);      // feedback 6, algorithm 4
        ym(channel, 0xB4, 0xC3);      // both speakers, some vibrato
    }
    Z80_releaseBus();
    PSG_setNoise(PSG_NOISE_TYPE_WHITE, PSG_NOISE_FREQ_CLOCK4);
    for (u16 channel = 0; channel < 3; channel++)
        for (u16 step = 0; step < 8; step++)
            psgTones[channel][step] = (u16)(3579545UL / 32 / (220 + channel * 110 + step * 55));
}

// A short tune: each FM channel plays a note every 16 frames, staggered, with its timbre swept every frame, and the PSG
// arpeggiates over a noise rhythm. Repeats every 128 frames
static void soundFrame(u16 f) {
    Z80_requestBus(TRUE);
    for (u16 channel = 0; channel < 6; channel++) {
        u16 step = f + channel * 3;
        u8 key = (u8)(channel < 3 ? channel : channel + 1);
        if ((step & 15) == 0) {
            u16 note = notes[((step >> 4) + channel * 2) & 7];
            u16 block = 2 + channel % 4;
            YM2612_writeReg(0, 0x28, key);
            ym(channel, 0xA4, (u8)((block << 3) | (note >> 8)));
            ym(channel, 0xA0, (u8)(note & 0xFF));
            YM2612_writeReg(0, 0x28, 0xF0 | key);
        }
        ym(channel, 0x40, (u8)(0x18 + (sine[(f * 4 + channel * 40) & 255] >> 4)));
    }
    Z80_releaseBus();
    for (u16 channel = 0; channel < 3; channel++) {
        PSG_setTone(channel, psgTones[channel][(f >> 2) & 7]);
        PSG_setEnvelope(channel, 3 + ((f + channel * 5) & 7));
    }
    PSG_setEnvelope(3, (f & 7) == 0 ? 2 : 10);
}

static void makeTiles(void) {
    static u32 tiles[16 * 8];
    // Background: diamonds outlined in palette 0's colours, see-through inside and out to the backdrop, which the
    // horizontal interrupt recolours on every line
    for (u16 t = 0; t < 16; t++)
        for (u16 y = 0; y < 8; y++) {
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                s16 d = (s16)((x < 4 ? 3 - x : x - 4) + (y < 4 ? 3 - y : y - 4));
                row = (row << 4) | (d == 3 ? 4 + (t & 3) * 3 : 0);
            }
            tiles[t * 8 + y] = row;
        }
    VDP_loadTileData(tiles, T_BG, 16, CPU);
    // Foreground: rings with see-through gaps
    for (u16 t = 0; t < 16; t++)
        for (u16 y = 0; y < 8; y++) {
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                s16 dx = (s16)(x * 2) - 7, dy = (s16)(y * 2) - 7;
                u16 d = (u16)(dx * dx + dy * dy);
                row = (row << 4) | ((d >= 26 && d <= 50) ? 4 + (t & 3) * 3 : 0);
            }
            tiles[t * 8 + y] = row;
        }
    VDP_loadTileData(tiles, T_FG, 16, CPU);
    // Sprites: a 16 x 32 capsule, shaded, in the order the VDP reads a sprite's tiles (down each column), then four
    // colourings of it
    for (u16 column = 0; column < 2; column++)
        for (u16 tile = 0; tile < 4; tile++)
            for (u16 y = 0; y < 8; y++) {
                u32 row = 0;
                for (u16 x = 0; x < 8; x++) {
                    s16 dx = (s16)((column * 8 + x) * 2) - 15, dy = (s16)((tile * 8 + y) * 2) - 31;
                    s32 d = (s32)dx * dx * 4 + (s32)dy * dy;
                    row = (row << 4) | (d < 900 ? 15 - (u16)(d / 70) : 0);
                }
                tiles[(column * 4 + tile) * 8 + y] = row;
            }
    for (u16 image = 0; image < 4; image++) {
        for (u16 i = 0; i < 64; i++) {
            u32 row = 0, source = tiles[i];
            for (u16 n = 0; n < 8; n++) {
                u32 pixel = (source >> 28) & 15;
                source <<= 4;
                row = (row << 4) | (pixel ? pixel - image : 0);
            }
            animFrames[0][i] = row; // scratch until makeAnimFrames
        }
        VDP_loadTileData(animFrames[0], T_SPRITE + image * 8, 8, CPU);
    }
    static const u32 solid[8] = { 0x11111111, 0x11111111, 0x11111111, 0x11111111,
                                  0x11111111, 0x11111111, 0x11111111, 0x11111111 };
    VDP_loadTileData(solid, T_SOLID, 1, CPU);
    // Two sets of tiles streamed in turn: small squares, in two sizes
    for (u16 set = 0; set < 2; set++)
        for (u16 i = 0; i < STREAM_TILES * 8; i++) {
            u16 y = i & 7, t = i >> 3;
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                bool inside = set ? (x >= 2 && x <= 5 && y >= 2 && y <= 5) : (x >= 3 && x <= 4 && y >= 3 && y <= 4);
                row = (row << 4) | (inside ? 4 + (t & 3) * 3 : 0);
            }
            streamTiles[set][i] = row;
        }
}

// The animated tiles: diamond outlines that grow and shrink, each tile a step behind the last
static void makeAnimFrames(void) {
    for (u16 frame4 = 0; frame4 < 4; frame4++)
        for (u16 t = 0; t < ANIM_TILES; t++)
            for (u16 y = 0; y < 8; y++) {
                u16 size = (t + frame4) & 3;
                u32 row = 0;
                for (u16 x = 0; x < 8; x++) {
                    s16 d = (s16)((x < 4 ? 3 - x : x - 4) + (y < 4 ? 3 - y : y - 4));
                    row = (row << 4) | (d == (s16)size ? 4 + (t & 3) * 3 : 0);
                }
                animFrames[frame4][t * 8 + y] = row;
            }
}

static void makeColors(void) {
    // Palette 0: the backdrop, the text bar, greens to blues, white; 1: warm; 2, 3: the sprites, light to dark
    for (u16 i = 0; i < 16; i++) {
        PAL_setColor(i, COLOR(i >> 2, 7, 7 - (i >> 1)));
        PAL_setColor(16 + i, COLOR(7, 7 - (i >> 1), i >> 1));
        PAL_setColor(32 + i, COLOR(i >> 1, i >> 1, 7));
        PAL_setColor(48 + i, COLOR(7, i >> 1, 3));
    }
    PAL_setColor(0, COLOR(0, 0, 0));
    PAL_setColor(1, COLOR(0, 0, 1)); // the text bar
    PAL_setColor(15, COLOR(7, 7, 7)); // the text
}

static void makePlanes(void) {
    for (u16 y = 0; y < 32; y++)
        for (u16 x = 0; x < 64; x++) {
            u16 b = ((x + y) & 1) ? T_BG + ((x + y * 3) & 15) : T_ANIM + ((x + y * 8) & 63);
            VDP_setTileMapXY(BG_B, TILE_ATTR_FULL(PAL0, 0, 0, 0, b), x, y);
            u16 a = (((x >> 2) + (y >> 2)) & 1) ? T_FG + ((x + y * 5) & 15) : T_STREAM + ((x + y * 3) & 63);
            VDP_setTileMapXY(BG_A, TILE_ATTR_FULL(PAL1, 0, 0, 0, a), x, y);
        }
}

// Our own 5 x 7 letters, only those the names need, light on the text bar's colour
static const char *const glyphs[] = {
    " ", ".....|.....|.....|.....|.....|.....|.....",
    "A", ".###.|#...#|#...#|#####|#...#|#...#|#...#",
    "B", "####.|#...#|#...#|####.|#...#|#...#|####.",
    "D", "####.|#...#|#...#|#...#|#...#|#...#|####.",
    "E", "#####|#....|#....|####.|#....|#....|#####",
    "G", ".###.|#...#|#....|#.###|#...#|#...#|.###.",
    "I", ".###.|..#..|..#..|..#..|..#..|..#..|.###.",
    "L", "#....|#....|#....|#....|#....|#....|#####",
    "M", "#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#",
    "N", "#...#|##..#|#.#.#|#..##|#...#|#...#|#...#",
    "O", ".###.|#...#|#...#|#...#|#...#|#...#|.###.",
    "R", "####.|#...#|#...#|####.|#.#..|#..#.|#...#",
    "S", ".####|#....|#....|.###.|....#|....#|####.",
    "T", "#####|..#..|..#..|..#..|..#..|..#..|..#..",
    "V", "#...#|#...#|#...#|#...#|#...#|.#.#.|..#..",
    "Y", "#...#|#...#|.#.#.|..#..|..#..|..#..|..#..",
};
#define GLYPHS (sizeof(glyphs) / sizeof(glyphs[0]) / 2)

static void showName(void) {
    u32 tile[8];
    for (u16 g = 0; g < GLYPHS; g++) {
        const char *p = glyphs[g * 2 + 1];
        for (u16 y = 0; y < 8; y++) {
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                bool on = y < 7 && x >= 1 && x <= 5 && p[y * 6 + x - 1] == '#';
                row = (row << 4) | (on ? 15 : 1);
            }
            tile[y] = row;
        }
        VDP_loadTileData(tile, T_FONT + g, 1, CPU);
    }
    // Overseas NTSC consoles are Genesis; the rest are Mega Drive
    u8 version = *(vu8 *)0xA10001;
    const char *name = ((version & 0x80) && !(version & 0x40)) ? "RETROASSEMBLY GENESIS STRESS TEST"
                                                               : "RETROASSEMBLY MEGA DRIVE STRESS TEST";
    u16 length = (u16)strlen(name), start = (u16)((40 - length) / 2);
    VDP_setWindowVPos(FALSE, 3);
    VDP_fillTileMapRect(WINDOW, TILE_ATTR_FULL(PAL0, 1, 0, 0, T_SOLID), 0, 0, 40, 3);
    for (u16 i = 0; i < length; i++)
        for (u16 g = 0; g < GLYPHS; g++)
            if (glyphs[g * 2][0] == name[i]) VDP_setTileMapXY(WINDOW, TILE_ATTR_FULL(PAL0, 1, 0, 0, T_FONT + g), start + i, 1);
}

// The next frame's scroll tables, sprites and tiles, queued to go to the VDP by DMA at the next vertical blank
static void prepareFrame(u16 f) {
    s16 *a = scrollA, *b = scrollB;
    const s16 *fromA = &waveA[(f * 3) & 255], *fromB = &waveB[f & 255];
    s16 baseA = (s16)(-(s16)(f * 2)), baseB = (s16)(-(s16)f);
    for (u16 y = LINES; y; y--) {
        *a++ = baseA + *fromA++;
        *b++ = baseB + *fromB++;
    }
    VDP_setHorizontalScrollLine(BG_A, 0, scrollA, LINES, DMA_QUEUE);
    VDP_setHorizontalScrollLine(BG_B, 0, scrollB, LINES, DMA_QUEUE);

    // Four bands of 20 sprites, 16 pixels wide, so each band fills a line's 20 sprites and 320 pixels
    // Only the places change: size, link and tile are set once, in makeSprites
    VDPSprite *sprite = vdpSpriteCache;
    for (u16 band = 0; band < 4; band++) {
        u16 phaseX = (f * 2 + band * 160) & 255, phaseY = (f * 3) & 255; // the same in every band, so bands never overlap
        s16 x = 0x80, top = (s16)(0x80 + 32 + band * 48);
        for (u16 column = 20; column; column--, sprite++) {
            sprite->x = x + waveA[phaseX];
            sprite->y = top + waveA[phaseY] * 2;
            x += 16;
            phaseX = (phaseX + 8) & 255;
            phaseY = (phaseY + 12) & 255;
        }
    }
    VDP_updateSprites(SPRITES, DMA_QUEUE);

    VDP_loadTileData(animFrames[(f >> 4) & 3], T_ANIM, ANIM_TILES, DMA_QUEUE);
    VDP_loadTileData(streamTiles[(f >> 6) & 1], T_STREAM, STREAM_TILES, DMA_QUEUE);
}

static void makeSprites(void) {
    for (u16 i = 0; i < SPRITES; i++) {
        u16 column = i % 20, band = i / 20;
        VDP_setSpriteFull(i, 0, 0, SPRITE_SIZE(2, 4),
                          TILE_ATTR_FULL(PAL2 + (i & 1), (i >> 1) & 1, 0, column & 1, T_SPRITE + ((i + band) & 3) * 8),
                          i == SPRITES - 1 ? 0 : (u8)(i + 1));
    }
}

// Work for the 68000 between frames: turning 32 points about one axis and projecting them, a few at a time
static s16 points[32][3];
static s16 projected[32][2];
static u16 angle, next;

static void makePoints(void) {
    for (u16 i = 0; i < 32; i++) {
        points[i][0] = sine[(i * 8) & 255];
        points[i][1] = sine[(i * 24 + 64) & 255];
        points[i][2] = sine[(i * 40 + 32) & 255];
    }
}

static void busyWork(void) {
    s16 c = sine[(angle + 64) & 255], s = sine[angle & 255];
    for (u16 n = 0; n < 4; n++) {
        s16 *p = points[next];
        s16 x = (s16)(((s32)p[0] * c - (s32)p[2] * s) >> 7);
        s16 z = (s16)(((s32)p[0] * s + (s32)p[2] * c) >> 7);
        s16 depth = (s16)(z + 320);
        projected[next][0] = (s16)(((s32)x << 7) / depth);
        projected[next][1] = (s16)(((s32)p[1] << 7) / depth);
        next = (next + 1) & 31;
        if (next == 0) angle++;
    }
}

int main(bool hardReset) {
    (void)hardReset;
    makeSine();
    makeTables();
    makePoints();
    Z80_loadCustomDriver(z80Program, sizeof(z80Program));
    soundInit();

    VDP_setScreenWidth320();
    VDP_setPlaneSize(64, 32, TRUE);
    VDP_setScrollingMode(HSCROLL_LINE, VSCROLL_PLANE);
    VDP_setBackgroundColor(0);
    makeColors();
    makeTiles();
    makeAnimFrames();
    makeSprites();
    makePlanes();
    showName();

    rasterNext = raster;
    SYS_disableInts();
    SYS_setVIntCallback(vint);
    SYS_setHIntCallback(hintRaster);
    VDP_setHIntCounter(0);
    VDP_setHInterrupt(TRUE);
    SYS_enableInts();

    while (TRUE) {
        while (!vblank) busyWork();
        vblank = 0;
        // Send what the last frame prepared, with the horizontal interrupt held off so it can't break into the
        // VDP writes
        SYS_disableInts();
        SYS_doVBlankProcessEx(IMMEDIATELY);
        SYS_enableInts();
        frame++;
        soundFrame(frame);
        prepareFrame(frame);
    }
    return 0;
}
