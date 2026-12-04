// The 68000's half of RetroAssembly's 32X stress test: the Genesis under the 32X worked as hard as the Genesis test
// works it, in the same calm scene of hills, flowers and lanterns, here under the SH-2s' sky. Every frame it moves all
// 80 sprites, 20 to a line, scrolls both planes line by line, sets their vertical scroll and the backdrop colour on
// every line from the horizontal interrupt, sends new tiles, scroll tables and sprites by DMA, plays all six FM
// channels and the four PSG channels, and keeps the Z80 reading the ROM. Between frames it works out a spinning cloud
// of points. It also starts the SH-2s (see ../sh2/main.c)
#include <stdint.h>

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef int16_t s16;
typedef int32_t s32;

#define VDP_DATA (*(volatile u16 *)0xC00000)
#define VDP_DATA32 (*(volatile u32 *)0xC00000)
#define VDP_CTRL (*(volatile u16 *)0xC00004)
#define VDP_CTRL32 (*(volatile u32 *)0xC00004)
#define VRAM_WRITE(a) (0x40000000UL | ((u32)((a) & 0x3FFF) << 16) | ((a) >> 14))
#define CRAM_WRITE(a) (0xC0000000UL | ((u32)(a) << 16))
#define VSRAM_WRITE(a) (0x40000010UL | ((u32)(a) << 16))
#define PSG (*(volatile u8 *)0xC00011)
#define YM ((volatile u8 *)0xA04000)
#define Z80_RAM ((volatile u8 *)0xA00000)
#define Z80_BUSREQ (*(volatile u16 *)0xA11100)
#define Z80_RESET (*(volatile u16 *)0xA11200)
// The 32X's registers as the 68000 sees them
#define ADAPTER (*(volatile u8 *)0xA15100)
#define COMM ((volatile u16 *)0xA15120)

#define LINES 224
#define SPRITES 80
#define PLANE_A 0xC000
#define PLANE_B 0xE000
#define WINDOW 0xB000
#define SPRITE_TABLE 0xF800
#define HSCROLL_TABLE 0xFC00

// Tiles in video memory
#define T_ANIM 16
#define ANIM_TILES 64
#define T_STREAM (T_ANIM + ANIM_TILES)
#define STREAM_TILES 64
#define T_SPRITE (T_STREAM + STREAM_TILES)
#define T_SOLID (T_SPRITE + 32)
#define T_FONT (T_SOLID + 1)
#define T_FARFILL (T_FONT + 16)
#define T_SCENE (T_FARFILL + 1)

#define COLOR(r, g, b) ((u16)(((b) << 9) | ((g) << 5) | ((r) << 1)))
#define TILE(pal, prio, index) ((u16)(((prio) << 15) | ((pal) << 13) | (index)))

static s16 sine[256];
// The animated tiles' four frames, made at the start, one sent each frame
static u32 animFrames[4][ANIM_TILES * 8];
static u32 streamTiles[2][STREAM_TILES * 8];
static u16 hscroll[LINES * 2];
static u16 sprites[SPRITES * 4];
// What the horizontal interrupt (HInt, in crt0.s) sets, line by line: both planes' vertical scroll (A in the high
// word) and the backdrop. A loop of 256 entries, twice over; each frame starts two further on
typedef struct {
    u32 vscroll;
    u16 backdrop;
    u16 unused; // 8 bytes an entry, as HInt steps
} Raster;
static Raster raster[512];
extern const Raster *volatile rasterNext;
void HInt(void);
// The planes' horizontal waves, twice over so a line's run never wraps
static s16 waveA[512], waveB[512];
static s16 bobX[256], bobY[256];
static u16 psgTones[3][8];
static volatile u16 vblank;
static u16 frame;

static void vdpReg(u16 reg, u8 value) { VDP_CTRL = 0x8000 | (reg << 8) | value; }

// DMA from work RAM to video memory; words must not cross a 128 KB boundary in the source
static void dmaVram(const void *source, u16 dest, u16 words) {
    u32 from = (u32)source >> 1;
    vdpReg(19, words & 0xFF);
    vdpReg(20, words >> 8);
    vdpReg(21, from & 0xFF);
    vdpReg(22, (from >> 8) & 0xFF);
    vdpReg(23, (from >> 16) & 0x7F);
    VDP_CTRL32 = VRAM_WRITE(dest) | 0x80;
}

static void writeVram(u16 dest, const u32 *data, u16 longs) {
    VDP_CTRL32 = VRAM_WRITE(dest);
    while (longs--) VDP_DATA32 = *data++;
}

static void makeSine(void) {
    for (u16 i = 0; i < 128; i++) {
        s16 value = (s16)((4 * (s32)i * (128 - i)) >> 7);
        sine[i] = value;
        sine[i + 128] = -value;
    }
}

__attribute__((interrupt)) void VInt(void) {
    rasterNext = &raster[(frame >> 3) & 255];
    vblank = 1;
}

// --- Sound: as the Genesis test ---

static const u8 z80Program[] = {
    0xF3, 0x31, 0x00, 0x20,       // di; ld sp, 2000h
    0x21, 0x00, 0x80, 0x06, 0x00, // loop: ld hl, 8000h; ld b, 0
    0x7E, 0x81, 0x4F, 0x23,       // read: ld a, (hl); add a, c; ld c, a; inc hl
    0x10, 0xFA,                   // djnz read
    0x32, 0x00, 0x1F, 0x18, 0xF0, // ld (1F00h), a; jr loop
};
static const u16 notes[8] = { 644, 723, 811, 859, 964, 1082, 1214, 1288 };

static void busTake(void) {
    Z80_BUSREQ = 0x100;
    while (Z80_BUSREQ & 0x100) {}
}
static void busRelease(void) { Z80_BUSREQ = 0; }

static void ymWrite(u16 part, u8 reg, u8 value) {
    while (YM[0] & 0x80) {}
    YM[part * 2] = reg;
    __asm__ volatile("nop");
    YM[part * 2 + 1] = value;
}
static void ym(u16 channel, u8 reg, u8 value) { ymWrite(channel >= 3, (u8)(reg + channel % 3), value); }

static void psgVolume(u16 channel, u16 attenuation) { PSG = (u8)(0x90 | (channel << 5) | attenuation); }

static void soundInit(void) {
    Z80_RESET = 0x100;
    busTake();
    for (u16 i = 0; i < sizeof(z80Program); i++) Z80_RAM[i] = z80Program[i];
    Z80_RESET = 0;
    for (volatile u16 wait = 0; wait < 32; wait++) {}
    busRelease();
    Z80_RESET = 0x100;

    busTake();
    ymWrite(0, 0x22, 0x0B);
    ymWrite(0, 0x27, 0x00);
    ymWrite(0, 0x2B, 0x00);
    for (u16 channel = 0; channel < 6; channel++) {
        for (u16 op = 0; op < 4; op++) {
            u16 carrier = op >= 2; // algorithm 4: the operators at register offsets 8 and 12 are heard
            ym(channel, (u8)(0x30 + op * 4), (u8)(op == 0 ? 1 + channel % 4 : 1));
            ym(channel, (u8)(0x40 + op * 4), carrier ? 0x18 : 0x22);
            ym(channel, (u8)(0x50 + op * 4), 0x1F);
            ym(channel, (u8)(0x60 + op * 4), 0x08);
            ym(channel, (u8)(0x70 + op * 4), 0x04);
            ym(channel, (u8)(0x80 + op * 4), 0x2F);
            ym(channel, (u8)(0x90 + op * 4), 0x00);
        }
        ym(channel, 0xB0, 0x34);
        ym(channel, 0xB4, 0xC3);
    }
    busRelease();
    PSG = 0xE5; // noise: white, the middle rate
    for (u16 channel = 0; channel < 3; channel++)
        for (u16 step = 0; step < 8; step++)
            psgTones[channel][step] = (u16)(3579545UL / 32 / (220 + channel * 110 + step * 55));
}

static void soundFrame(u16 f) {
    busTake();
    for (u16 channel = 0; channel < 6; channel++) {
        u16 step = f + channel * 3;
        u8 key = (u8)(channel < 3 ? channel : channel + 1);
        if ((step & 15) == 0) {
            u16 note = notes[((step >> 4) + channel * 2) & 7];
            u16 block = 2 + channel % 4;
            ymWrite(0, 0x28, key);
            ym(channel, 0xA4, (u8)((block << 3) | (note >> 8)));
            ym(channel, 0xA0, (u8)(note & 0xFF));
            ymWrite(0, 0x28, (u8)(0xF0 | key));
        }
        ym(channel, 0x40, (u8)(0x18 + (sine[(f * 4 + channel * 40) & 255] >> 4)));
    }
    busRelease();
    for (u16 channel = 0; channel < 3; channel++) {
        u16 value = psgTones[channel][(f >> 2) & 7];
        PSG = (u8)(0x80 | (channel << 5) | (value & 15));
        PSG = (u8)((value >> 4) & 0x3F);
        psgVolume(channel, 3 + ((f + channel * 5) & 7));
    }
    psgVolume(3, (f & 7) == 0 ? 2 : 10);
}

// --- Graphics ---

// Our own 5 x 7 letters, only those the name needs
static const char *const glyphs[] = {
    " ", ".....|.....|.....|.....|.....|.....|.....",
    "A", ".###.|#...#|#...#|#####|#...#|#...#|#...#",
    "B", "####.|#...#|#...#|####.|#...#|#...#|####.",
    "E", "#####|#....|#....|####.|#....|#....|#####",
    "L", "#....|#....|#....|#....|#....|#....|#####",
    "M", "#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#",
    "O", ".###.|#...#|#...#|#...#|#...#|#...#|.###.",
    "R", "####.|#...#|#...#|####.|#.#..|#..#.|#...#",
    "S", ".####|#....|#....|.###.|....#|....#|####.",
    "T", "#####|..#..|..#..|..#..|..#..|..#..|..#..",
    "Y", "#...#|#...#|.#.#.|..#..|..#..|..#..|..#..",
    "X", "#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#",
    "2", ".###.|#...#|....#|..##.|.#...|#....|#####",
    "3", "####.|....#|....#|.###.|....#|....#|####.",
};
#define GLYPHS (sizeof(glyphs) / sizeof(glyphs[0]) / 2)

static void makeFont(void) {
    u32 tile[8];
    for (u16 g = 0; g < GLYPHS; g++) {
        const char *p = glyphs[g * 2 + 1];
        for (u16 y = 0; y < 8; y++) {
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                u16 on = y < 7 && x >= 1 && x <= 5 && p[y * 6 + x - 1] == '#';
                row = (row << 4) | (on ? 15 : 1);
            }
            tile[y] = row;
        }
        writeVram((T_FONT + g) * 32, tile, 8);
    }
}

static void showName(void) {
    static const char name[] = "RETROASSEMBLY 32X STRESS TEST";
    u16 start = (u16)((40 - (sizeof(name) - 1)) / 2);
    for (u16 row = 0; row < 3; row++) {
        VDP_CTRL32 = VRAM_WRITE(WINDOW + row * 128);
        for (u16 x = 0; x < 64; x++) {
            u16 tile = T_SOLID;
            if (row == 1 && x >= start && x < start + sizeof(name) - 1)
                for (u16 g = 0; g < GLYPHS; g++)
                    if (glyphs[g * 2][0] == name[x - start]) tile = T_FONT + g;
            VDP_DATA = TILE(0, 1, tile);
        }
    }
}

// --- The scene: the SH-2s' sky behind, far hills on plane B, near hills with flowers on plane
// A, and soft lanterns floating over them. Soft colours, close in brightness, and slow motion only

// Where the hills' tops are, in screen lines, for each pixel column of the 512-pixel-wide planes
static u8 farTop[512], nearTop[512];

static void setMap(u16 plane, u16 column, u16 row, u16 entry) {
    VDP_CTRL32 = VRAM_WRITE(plane + (row * 64 + column) * 2);
    VDP_DATA = entry;
}

static void makeHills(void) {
    for (u16 px = 0; px < 512; px++) {
        u16 a = px >> 1; // a full turn of the sine table across the plane
        farTop[px] = (u8)(104 + ((sine[(a * 2 + 20) & 255] * 14) >> 7) + ((sine[(a * 5 + 50) & 255] * 7) >> 7));
        nearTop[px] = (u8)(162 + ((sine[(a * 3 + 90) & 255] * 10) >> 7) + ((sine[(a * 7) & 255] * 5) >> 7));
    }
}

// One tile of a hill's edge: colour 0 (see-through) above the top, rim just below it, body further down
static void hillTile(u32 *tile, const u8 *tops, u16 column, u16 row, u16 rim, u16 body) {
    for (u16 y = 0; y < 8; y++) {
        u16 line = row * 8 + y;
        u32 bits = 0;
        for (u16 x = 0; x < 8; x++) {
            u16 top = tops[column * 8 + x];
            bits = (bits << 4) | (line < top ? 0 : line < top + 3 ? rim : body);
        }
        tile[y] = bits;
    }
}

// A plane of hills: see-through rows above the tops, the edge tiles (made here, from T_SCENE + *next), then fill.
// fill(column, row) gives the tile for rows wholly inside the hill
static void makeHillPlane(u16 plane, u16 palette, const u8 *tops, u16 rim, u16 body, u16 *next,
                          u16 (*fill)(u16, u16)) {
    u32 tile[8];
    for (u16 column = 0; column < 64; column++) {
        u16 highest = 255, lowest = 0;
        for (u16 x = 0; x < 8; x++) {
            u16 top = tops[column * 8 + x];
            if (top < highest) highest = top;
            if (top > lowest) lowest = top;
        }
        for (u16 row = 0; row < 32; row++) {
            u16 index;
            if (row * 8 + 7 < highest) index = 0;            // all sky
            else if (row * 8 >= lowest + 3) index = fill(column, row);
            else {
                hillTile(tile, tops, column, row, rim, body);
                index = T_SCENE + (*next)++;
                writeVram(index * 32, tile, 8);
            }
            setMap(plane, column, row, TILE(palette, 0, index));
        }
    }
}

static u16 farFill(u16 column, u16 row) {
    (void)column;
    (void)row;
    return T_FARFILL;
}

// The near hills: grass, with a flower in every eighth column
static u16 nearFill(u16 column, u16 row) {
    if ((column & 7) == 3 && row >= 25) return T_ANIM + ((column >> 3) + row * 3) % ANIM_TILES;
    return T_STREAM + ((column * 5 + row * 3) & (STREAM_TILES - 1));
}

static void setColor(u16 index, u16 color) {
    VDP_CTRL32 = CRAM_WRITE(index * 2);
    VDP_DATA = color;
}

static void makeColors(void) {
    for (u16 i = 0; i < 64; i++) setColor(i, 0);
    // Palette 0: the sky (the backdrop, set line by line), the text bar, the far hills' rim and body, the text
    setColor(1, COLOR(1, 1, 2));
    setColor(2, COLOR(3, 3, 5));
    setColor(3, COLOR(2, 2, 4));
    setColor(15, COLOR(5, 5, 6));
    // Palette 1: the near hills' rim, body and grass, the flowers and their stems
    setColor(16 + 2, COLOR(2, 4, 3));
    setColor(16 + 3, COLOR(1, 3, 2));
    setColor(16 + 4, COLOR(2, 3, 2));
    setColor(16 + 5, COLOR(5, 3, 4));
    setColor(16 + 6, COLOR(5, 4, 3));
    setColor(16 + 7, COLOR(4, 4, 5));
    setColor(16 + 8, COLOR(1, 4, 2));
    // Palettes 2 and 3: the lanterns, warm amber and soft rose, light in the middle to dimmer at the edge
    for (u16 i = 1; i < 16; i++) {
        u16 k = (i - 1) * 3 / 14; // 0 to 3
        setColor(32 + i, COLOR(6 - (k >> 1), 5 - (k >> 1) - (k >> 2), 3 - (k >> 1)));
        setColor(48 + i, COLOR(6 - (k >> 1), 4 - (k >> 1), 4 - (k >> 1)));
    }
}

static void makeTiles(void) {
    static u32 tiles[64];
    // Lanterns: a soft 10 x 22 oval in a 16 x 32 sprite, in the order the VDP reads a sprite's tiles (down each column)
    for (u16 column = 0; column < 2; column++)
        for (u16 tile = 0; tile < 4; tile++)
            for (u16 y = 0; y < 8; y++) {
                u32 row = 0;
                for (u16 x = 0; x < 8; x++) {
                    s16 dx = (s16)((column * 8 + x) * 2) - 15, dy = (s16)((tile * 8 + y) * 2) - 31;
                    s32 d = (s32)dx * dx * 5 + (s32)dy * dy;
                    row = (row << 4) | (d < 500 ? 1 + (u16)(d * 14 / 500) : 0);
                }
                tiles[(column * 4 + tile) * 8 + y] = row;
            }
    for (u16 image = 0; image < 4; image++) writeVram((T_SPRITE + image * 8) * 32, tiles, 64);
    static const u32 solid[8] = { 0x11111111, 0x11111111, 0x11111111, 0x11111111,
                                  0x11111111, 0x11111111, 0x11111111, 0x11111111 };
    writeVram(T_SOLID * 32, solid, 8);
    static const u32 farFillTile[8] = { 0x33333333, 0x33333333, 0x33333333, 0x33333333,
                                        0x33333333, 0x33333333, 0x33333333, 0x33333333 };
    writeVram(T_FARFILL * 32, farFillTile, 8);
    // Grass: the near hills' body with a few blades a shade lighter. Both streamed sets are the same, so sending
    // them in turn changes nothing on screen
    for (u16 set = 0; set < 2; set++)
        for (u16 i = 0; i < STREAM_TILES * 8; i++) {
            u16 y = i & 7, t = i >> 3;
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) row = (row << 4) | (((x * 3 + y * 5 + t * 7) % 11) == 0 ? 4 : 3);
            streamTiles[set][i] = row;
        }
    u16 next = 0;
    makeHills();
    makeHillPlane(PLANE_B, 0, farTop, 2, 3, &next, farFill);
    makeHillPlane(PLANE_A, 1, nearTop, 2, 3, &next, nearFill);
}

// The flowers, in four frames: they lean a pixel one way, stand, lean the other way, stand. Each frame is sent at the
// next vertical blank, one step every 16 frames
static void makeAnimFrames(void) {
    static const s16 leans[4] = { 0, 1, 0, -1 };
    for (u16 frame4 = 0; frame4 < 4; frame4++)
        for (u16 t = 0; t < ANIM_TILES; t++)
            for (u16 y = 0; y < 8; y++) {
                s16 lean = y < 4 ? leans[frame4] : 0;
                u32 row = 0;
                for (u16 x = 0; x < 8; x++) {
                    s16 dx = (s16)x - 3 - lean, dy = (s16)y - 2;
                    u16 c = 3;
                    if (y >= 1 && y <= 3 && (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy) <= 1) c = 5 + t % 3;
                    else if (y > 3 && x == (u16)(3 + (y < 5 ? lean : 0))) c = 8;
                    row = (row << 4) | c;
                }
                animFrames[frame4][t * 8 + y] = row;
            }
}

static void makeTables(void) {
    // Each line's backdrop (behind the 32X's sky, so unseen) and both planes' vertical scroll, level; each line's
    // own horizontal offset on top of its plane's drift, level too, as the hills keep their shape
    for (u16 k = 0; k < 512; k++) {
        raster[k].vscroll = 0;
        u16 glow = (u16)((128 - sine[(k + 64) & 255]) >> 5);
        if (glow > 7) glow = 7;
        raster[k].backdrop = COLOR(1 + glow * 3 / 7, 1 + glow * 2 / 7, 3 + glow * 3 / 7);
        waveA[k] = 0;
        waveB[k] = 0;
    }
    // The lanterns' slow bob: 2 pixels either way across, 4 up and down
    for (u16 i = 0; i < 256; i++) {
        bobX[i] = sine[i] >> 6;
        bobY[i] = sine[i] >> 5;
    }
}

// Sprites: 2 x 4 tiles each, linked in order; only their places change after this
static void makeSprites(void) {
    for (u16 i = 0; i < SPRITES; i++) {
        u16 column = i % 20, band = i / 20;
        u16 *s = &sprites[i * 4];
        s[1] = (u16)((7 << 8) | (i == SPRITES - 1 ? 0 : i + 1));
        s[2] = TILE(2 + (i & 1), 0, T_SPRITE + ((i + band) & 3) * 8) | ((column & 1) << 11);
    }
}

static void prepareFrame(u16 f) {
    u16 *h = hscroll;
    const s16 *fromA = &waveA[(f * 3) & 255], *fromB = &waveB[f & 255];
    s16 baseA = (s16)(-(s16)(f >> 1)), baseB = (s16)(-(s16)(f >> 2)); // near hills drift twice as fast as far
    u16 bob = f >> 1;
    for (u16 y = LINES; y; y--) {
        *h++ = (u16)(baseA + *fromA++);
        *h++ = (u16)(baseB + *fromB++);
    }
    // Four bands of 20 lanterns, 16 pixels wide, so each band fills a line's 20 sprites and 320 pixels. They bob
    // slowly, the same in every band, so bands never overlap, and stay below the title and inside the screen
    u16 *s = sprites;
    for (u16 band = 0; band < 4; band++) {
        u16 phaseX = (bob + band * 160) & 255, phaseY = bob & 255;
        s16 x = 128 + 2, top = (s16)(128 + 28 + band * 44);
        for (u16 column = 20; column; column--, s += 4) {
            s[0] = (u16)(top + bobY[phaseY]);
            s[3] = (u16)(x + bobX[phaseX]);
            x += 16;
            phaseX = (phaseX + 8) & 255;
            phaseY = (phaseY + 12) & 255;
        }
    }
}

static void sendFrame(u16 f) {
    dmaVram(hscroll, HSCROLL_TABLE, LINES * 2);
    dmaVram(sprites, SPRITE_TABLE, SPRITES * 4);
    dmaVram(animFrames[(f >> 4) & 3], T_ANIM * 32, ANIM_TILES * 16);
    dmaVram(streamTiles[(f >> 6) & 1], T_STREAM * 32, STREAM_TILES * 16);
}

// Work between frames: turning 32 points about one axis and projecting them, a few at a time
static s16 points[32][3];
static s16 projected[32][2];
static u16 angle, next;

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

int main(void) {
    // Start the SH-2s, wait for the 32X to say they are running, give them the 32X's video, and tell them to go
    ADAPTER = 0;
    *(volatile u8 *)0xA15101 = 3;
    while (COMM[0] != 0x4D5F || COMM[1] != 0x4F4B || COMM[2] != 0x535F || COMM[3] != 0x4F4B) {} // "M_OK", "S_OK"
    ADAPTER = 0x80;
    COMM[6] = 0x474F; // "GO"

    makeSine();
    makeTables();
    for (u16 i = 0; i < 32; i++) {
        points[i][0] = sine[(i * 8) & 255];
        points[i][1] = sine[(i * 24 + 64) & 255];
        points[i][2] = sine[(i * 40 + 32) & 255];
    }
    soundInit();

    static const u8 registers[] = {
        0, 0x04, 1, 0x34, 2, PLANE_A >> 10, 3, WINDOW >> 10, 4, PLANE_B >> 13, 5, SPRITE_TABLE >> 9, 7, 0x00,
        10, 0, 11, 0x03, 12, 0x81, 13, HSCROLL_TABLE >> 10, 15, 2, 16, 0x01, 17, 0, 18, 3,
    };
    for (u16 i = 0; i < sizeof(registers); i += 2) vdpReg(registers[i], registers[i + 1]);
    VDP_CTRL32 = VRAM_WRITE(0);
    for (u16 i = 0; i < 0x8000; i++) VDP_DATA = 0;
    VDP_CTRL32 = VSRAM_WRITE(0);
    for (u16 i = 0; i < 40; i++) VDP_DATA = 0;
    makeColors();
    makeTiles();
    makeAnimFrames();
    makeSprites();
    makeFont();
    showName();
    prepareFrame(0);
    sendFrame(0);

    rasterNext = raster;
    __asm__ volatile("move.l %0, (0x70).w" : : "r"((u32)HInt)); // the 32X's writable horizontal interrupt vector
    vdpReg(0, 0x14);                    // horizontal interrupts, every line
    vdpReg(1, 0x74);                    // screen on, vertical interrupts, DMA
    __asm__ volatile("move.w #0x2000, %sr");

    while (1) {
        while (!vblank) busyWork();
        vblank = 0;
        __asm__ volatile("move.w #0x2700, %sr");
        sendFrame(frame);
        __asm__ volatile("move.w #0x2000, %sr");
        frame++;
        soundFrame(frame);
        prepareFrame(frame);
    }
}
