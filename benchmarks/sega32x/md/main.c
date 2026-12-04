// The 68000's half of RetroAssembly's 32X stress test: the Genesis under the 32X worked as hard as the Genesis test
// works it. Every frame it moves all 80 sprites, 20 to a line where they bunch up, scrolls both planes line by line,
// changes their vertical scroll and the backdrop colour on every line from the horizontal interrupt, sends new tiles,
// scroll tables and sprites by DMA, plays all six FM channels and the four PSG channels, and keeps the Z80 reading the
// ROM. Between frames it works out a spinning cloud of points. The planes are mostly see-through, over the SH-2s'
// picture (see ../sh2/main.c), which this program starts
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
#define T_BG 16
#define T_FG (T_BG + 16)
#define T_ANIM (T_FG + 16)
#define ANIM_TILES 64
#define T_STREAM (T_ANIM + ANIM_TILES)
#define STREAM_TILES 64
#define T_SPRITE (T_STREAM + STREAM_TILES)
#define T_SOLID (T_SPRITE + 32)
#define T_FONT (T_SOLID + 1)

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
    rasterNext = &raster[(frame * 2) & 255];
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

// Tiles: see-through backgrounds, so the SH-2s' picture shows between their shapes
static void makeTiles(void) {
    static u32 tiles[16 * 8];
    // Background: diamonds outlined in palette 0's colours, empty inside and out
    for (u16 t = 0; t < 16; t++)
        for (u16 y = 0; y < 8; y++) {
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                s16 d = (s16)((x < 4 ? 3 - x : x - 4) + (y < 4 ? 3 - y : y - 4));
                row = (row << 4) | (d == 3 ? 4 + (t & 3) * 3 : 0);
            }
            tiles[t * 8 + y] = row;
        }
    writeVram(T_BG * 32, tiles, 16 * 8);
    // Foreground: rings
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
    writeVram(T_FG * 32, tiles, 16 * 8);
    // Sprites: a 16 x 32 capsule shaded from the middle, in the VDP's order (down each column), in four colourings
    for (u16 image = 0; image < 4; image++) {
        for (u16 column = 0; column < 2; column++)
            for (u16 tile = 0; tile < 4; tile++)
                for (u16 y = 0; y < 8; y++) {
                    u32 row = 0;
                    for (u16 x = 0; x < 8; x++) {
                        s16 dx = (s16)((column * 8 + x) * 2) - 15, dy = (s16)((tile * 8 + y) * 2) - 31;
                        s32 d = (s32)dx * dx * 4 + (s32)dy * dy;
                        row = (row << 4) | (d < 900 ? 15 - (u16)(d / 70) - image : 0);
                    }
                    tiles[(column * 4 + tile) * 8 + y] = row;
                }
        writeVram((T_SPRITE + image * 8) * 32, tiles, 64);
    }
    static const u32 solid[8] = { 0x11111111, 0x11111111, 0x11111111, 0x11111111,
                                  0x11111111, 0x11111111, 0x11111111, 0x11111111 };
    writeVram(T_SOLID * 32, solid, 8);
    // Two sets of tiles sent in turn: small squares, in two sizes
    for (u16 set = 0; set < 2; set++)
        for (u16 i = 0; i < STREAM_TILES * 8; i++) {
            u16 y = i & 7, t = i >> 3;
            u32 row = 0;
            for (u16 x = 0; x < 8; x++) {
                u16 inside = set ? (x >= 2 && x <= 5 && y >= 2 && y <= 5) : (x >= 3 && x <= 4 && y >= 3 && y <= 4);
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

static void makeTables(void) {
    for (u16 k = 0; k < 512; k++) {
        u16 a = (u16)(sine[k & 255] >> 5), b = (u16)(sine[(k * 2) & 255] >> 6);
        raster[k].vscroll = ((u32)a << 16) | b;
        u16 shade = (u16)((sine[k & 255] + 128) >> 5);
        if (shade > 7) shade = 7;
        raster[k].backdrop = COLOR(shade >> 2, 0, 1 + (shade >> 1));
        waveA[k] = sine[k & 255] >> 4;
        waveB[k] = sine[k & 255] >> 5;
    }
}

// Sprites: 2 x 4 tiles each, linked in order; only their places change after this
static void makeSprites(void) {
    for (u16 i = 0; i < SPRITES; i++) {
        u16 column = i % 20, band = i / 20;
        u16 *s = &sprites[i * 4];
        s[1] = (u16)((7 << 8) | (i == SPRITES - 1 ? 0 : i + 1));
        s[2] = TILE(2 + (i & 1), (i >> 1) & 1, T_SPRITE + ((i + band) & 3) * 8) | ((column & 1) << 11);
    }
}

static void makeColors(void) {
    VDP_CTRL32 = CRAM_WRITE(0);
    for (u16 i = 0; i < 16; i++) VDP_DATA = i == 1 ? COLOR(0, 0, 1) : i == 15 ? COLOR(7, 7, 7) : COLOR(i >> 1, 7, 7 - (i >> 1));
    for (u16 i = 0; i < 16; i++) VDP_DATA = COLOR(7, 7 - (i >> 1), i >> 1);
    for (u16 i = 0; i < 16; i++) VDP_DATA = COLOR(i >> 1, i >> 1, 7);
    for (u16 i = 0; i < 16; i++) VDP_DATA = COLOR(7, i >> 1, 3);
}

static void makePlanes(void) {
    VDP_CTRL32 = VRAM_WRITE(PLANE_B);
    for (u16 y = 0; y < 32; y++)
        for (u16 x = 0; x < 64; x++)
            VDP_DATA = TILE(0, 0, ((x + y) & 1) ? T_BG + ((x + y * 3) & 15) : T_ANIM + ((x + y * 8) & 63));
    VDP_CTRL32 = VRAM_WRITE(PLANE_A);
    for (u16 y = 0; y < 32; y++)
        for (u16 x = 0; x < 64; x++)
            VDP_DATA = TILE(1, 0, (((x >> 2) + (y >> 2)) & 1) ? T_FG + ((x + y * 5) & 15) : T_STREAM + ((x + y * 3) & 63));
}

static void prepareFrame(u16 f) {
    u16 *h = hscroll;
    const s16 *fromA = &waveA[(f * 3) & 255], *fromB = &waveB[f & 255];
    s16 baseA = (s16)(-(s16)(f * 2)), baseB = (s16)(-(s16)f);
    for (u16 y = LINES; y; y--) {
        *h++ = (u16)(baseA + *fromA++);
        *h++ = (u16)(baseB + *fromB++);
    }
    // Four bands of 20 sprites, 16 pixels wide, so each band fills a line's 20 sprites and 320 pixels
    u16 *s = sprites;
    for (u16 band = 0; band < 4; band++) {
        u16 phaseX = (f * 2 + band * 160) & 255, phaseY = (f * 3) & 255; // the same in every band, so bands never overlap
        s16 x = 128, top = (s16)(128 + 32 + band * 48);
        for (u16 column = 20; column; column--, s += 4) {
            s[0] = (u16)(top + waveA[phaseY] * 2);
            s[3] = (u16)(x + waveA[phaseX]);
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
    makePlanes();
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
