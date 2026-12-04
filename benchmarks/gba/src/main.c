// RetroAssembly's GBA stress test: a steady, heavy load for measuring how well a device runs GBA games. Under the
// title, three tiled backgrounds in soft colours, a dusk sky, a floor of large squares and clouds, scroll slowly, 128 sprites turn and grow through
// 32 rotation matrices, and every line changes settings mid-frame: an HBlank DMA scrolls the clouds, and the HBlank
// interrupt slides the floor row by row and steps the sky's colour along a gradient. The CPU mixes four voices into
// the two DMA sound channels each frame, as games' sound engines do, while the four older tone and noise channels play
// beside them, then keeps busy until the next frame rather than waiting idle. It runs the same every frame, forever
#include <gba_console.h>
#include <gba_dma.h>
#include <gba_interrupt.h>
#include <gba_sound.h>
#include <gba_sprites.h>
#include <gba_timers.h>
#include <gba_video.h>
#include <math.h>
#include <stdio.h>
#include "art.h"

#define REG_WAITCNT_FAST (*(vu16 *)0x04000204)
#define SPRITES 128
#define MATRICES 32
// The DMA sound channels play 304 samples a frame: a sample every 924 cycles, 18,157 a second
#define SAMPLES 304
#define SAMPLE_CYCLES 924
#define VOICES 4

static s16 sine[256];

// Each line's scroll of the clouds for the HBlank DMA, two frames' worth
static u32 dmaLines[2][256];
static volatile int frame;

static u16 oam[SPRITES * 4];

static s8 mixA[2][SAMPLES] __attribute__((aligned(4)));
static s8 mixB[2][SAMPLES] __attribute__((aligned(4)));
static s8 waves[2][256];
static u32 phases[VOICES];
static const u32 steps[VOICES] = {
    // 16.16 steps through a 256-sample wave at 18,157 samples a second: 220, 330, 440 and 660 Hz
    (220u * 256u * 65536u) / 18157u,
    (330u * 256u * 65536u) / 18157u,
    (440u * 256u * 65536u) / 18157u,
    (660u * 256u * 65536u) / 18157u,
};

static u32 churned[512];
static volatile u32 churnSink;

#define HORIZON 104
static int skyColour;
// Each line's sky colour and the floor's speed, for the HBlank interrupt
static u16 sky[228];
static s16 depth[228];

static void setUpBackgrounds(void) {
    // The title on background 0, from libgba's console: its font at tile block 0, its map at map block 4, palette 15
    consoleDemoInit();
    iprintf("\x1b[1;1HRETROASSEMBLY GBA STRESS TEST");
    fflush(stdout);
    artTitleBar((u16 *)SCREEN_BASE_BLOCK(4), (u32 *)CHAR_BASE_BLOCK(0), BG_PALETTE, 1);

    // Backgrounds 1 to 3, 512 by 256 pixels, with tiles at tile block 1: clouds in front, the floor, the sky behind
    artTiles((u32 *)CHAR_BASE_BLOCK(1));
    artCloudMap((u16 *)SCREEN_BASE_BLOCK(24), 1, 4, 10);
    artFloorMap((u16 *)SCREEN_BASE_BLOCK(26), 2, HORIZON / 8);
    artSkyMap((u16 *)SCREEN_BASE_BLOCK(28), 3);
    artPalettes(BG_PALETTE, 3, 2, 1);
    skyColour = 3 * 16 + 1;
    BG_PALETTE[0] = ART_RGB(9, 10, 14);
    REG_BG0CNT = CHAR_BASE(0) | SCREEN_BASE(4) | BG_PRIORITY(0);
    REG_BG1CNT = CHAR_BASE(1) | SCREEN_BASE(24) | BG_SIZE(1) | BG_PRIORITY(1);
    REG_BG2CNT = CHAR_BASE(1) | SCREEN_BASE(26) | BG_SIZE(1) | BG_PRIORITY(2);
    REG_BG3CNT = CHAR_BASE(1) | SCREEN_BASE(28) | BG_SIZE(1) | BG_PRIORITY(3);

    for (int line = 0; line < 228; line++) {
        sky[line] = artSkyColour(line, HORIZON);
        // Rows of squares below the horizon, each nearer one sliding faster, at most half a pixel a frame, and the
        // squares' two shades close, so nothing flickers
        depth[line] = line >= HORIZON + 8 ? ((line - HORIZON - 8) >> 4) + 1 : 0;
    }
}

static void setUpSprites(void) {
    // 16 by 16 pixels, so all 128 fit in what the GBA can draw on a line (see moveSprites)
    for (int shape = 0; shape < 4; shape++) artSprite(&SPRITE_GFX[shape * 64], shape, 16);
    artSpritePalettes(SPRITE_PALETTE);
}

static inline int sinOf(int angle) { return sine[angle & 255]; }
static inline int cosOf(int angle) { return sine[(angle + 64) & 255]; }

// Positions and rotation matrices for this frame, in a copy of the sprite memory DMA'd over at the next VBlank. The
// sprites fly in a formation of 8 rows of 16, rows 16 lines apart, so no line has more than 16 of them: turning
// sprites take the GBA twice as long to draw, and with more on a line it would leave some out
static void moveSprites(int time) {
    int bob = (sinOf(time) * 3) >> 14;
    for (int sprite = 0; sprite < SPRITES; sprite++) {
        int column = sprite & 15, row = sprite >> 4;
        int x = column * 15 + ((sinOf(time + row * 20) * 6) >> 14);
        int y = 30 + row * 16 + bob;
        u16 *entry = &oam[sprite * 4];
        entry[0] = (y & 255) | ATTR0_ROTSCALE | ATTR0_COLOR_16 | ATTR0_SQUARE;
        entry[1] = (x & 511) | ATTR1_ROTDATA(sprite % MATRICES) | ATTR1_SIZE_16;
        entry[2] = ((sprite + row) & 3) * 4 | ATTR2_PRIORITY(1) | ATTR2_PALETTE((sprite + row) & 3);
    }
    for (int matrix = 0; matrix < MATRICES; matrix++) {
        // Turning slowly, a turn every eight seconds or so
        int angle = matrix * 8 + (time >> 1);
        // 8.8 fixed point, and inverse: between 248 and 296 shows them at a little under or over their size
        int scale = 272 + ((sinOf(matrix * 8 + (time >> 1)) * 24) >> 14);
        int c = (cosOf(angle) * scale) >> 14, s = (sinOf(angle) * scale) >> 14;
        u16 *group = &oam[matrix * 16];
        group[3] = c;
        group[7] = -s;
        group[11] = s;
        group[15] = c;
    }
}

// Each line's scroll of the clouds for the HBlank DMA, for the frame after this one
static void bendLines(int time, u32 *lines) {
    int y = cosOf(time) >> 12;
    for (int line = 0; line < 256; line++) {
        // The same on every line: a ripple that changed each frame would shimmer
        int x = time >> 1;
        lines[line] = (x & 0x1FF) | (u32)(y & 0x1FF) << 16;
    }
}

// The CPU's sound engine: four voices from two waves into the two DMA channels' next frame of samples
static void mix(s8 *left, s8 *right) {
    for (int i = 0; i < SAMPLES; i++) {
        int a = 0, b = 0;
        for (int voice = 0; voice < VOICES; voice++) {
            phases[voice] += steps[voice];
            int sample = waves[voice & 1][(phases[voice] >> 16) & 255];
            if (voice & 2) b += sample;
            else a += sample;
        }
        left[i] = a >> 2;
        right[i] = b >> 2;
    }
}

// Each line, for the next line: the floor below the horizon moves faster row by row the nearer it is, as if in
// perspective, and the sky's colour steps along its gradient
static void onHBlank(void) {
    int line = REG_VCOUNT + 1;
    if (line >= 228) line = 0;
    REG_BG2HOFS = (frame * depth[line]) >> 3;
    BG_PALETTE[skyColour] = sky[line];
}

static void startSound(void) {
    for (int i = 0; i < 256; i++) {
        waves[0][i] = sine[i] >> 9;
        waves[1][i] = i - 128;
    }
    REG_SOUNDCNT_X = SNDSTAT_ENABLE;
    // The four older channels at full volume on both sides, at half the DMA channels' level
    REG_SOUNDCNT_L = 0xFF77;
    REG_SOUNDCNT_H = DSOUNDCTRL_DMG50 | DSOUNDCTRL_A100 | DSOUNDCTRL_AR | DSOUNDCTRL_AL | DSOUNDCTRL_ATIMER(0) |
                     DSOUNDCTRL_ARESET | DSOUNDCTRL_B100 | DSOUNDCTRL_BR | DSOUNDCTRL_BL | DSOUNDCTRL_BTIMER(0) |
                     DSOUNDCTRL_BRESET;

    // Two square waves, 220 and 330 Hz, steady volume, no length limit
    REG_SOUND1CNT_L = 0;
    REG_SOUND1CNT_H = (2 << 6) | (8 << 12);
    REG_SOUND1CNT_X = (2048 - 596) | 0x8000;
    REG_SOUND2CNT_L = (1 << 6) | (8 << 12);
    REG_SOUND2CNT_H = (2048 - 397) | 0x8000;
    // The wave channel: a triangle of 32 steps written to bank 1 while bank 0 is selected, then played, 440 Hz
    REG_SOUND3CNT_L = SOUND3_STEP32 | SOUND3_SETBANK(0);
    for (int i = 0; i < 8; i++) {
        int a = i < 4 ? i * 4 : (7 - i) * 4, b = a + 2;
        int high = a < 16 ? a : 15, low = b < 16 ? b : 15;
        WAVE_RAM[i] = (high << 4 | low) | (high << 12 | low << 8);
    }
    REG_SOUND3CNT_L = SOUND3_STEP32 | SOUND3_SETBANK(1) | SOUND3_PLAY;
    REG_SOUND3CNT_H = 1 << 13;
    REG_SOUND3CNT_X = (2048 - 149) | 0x8000;
    // Noise, quiet
    REG_SOUND4CNT_L = 5 << 12;
    REG_SOUND4CNT_H = 0x8000 | (4 << 4) | 3;

    // Timer 0 paces both DMA channels; DMA 1 and 2 feed them from the CPU's mix
    mix(mixA[0], mixB[0]);
    REG_TM0CNT_L = 65536 - SAMPLE_CYCLES;
    REG_TM0CNT_H = TIMER_START;
}

static void restartSound(int half) {
    REG_DMA1CNT = 0;
    REG_DMA2CNT = 0;
    REG_DMA1SAD = (u32)mixA[half];
    REG_DMA1DAD = (u32)&REG_FIFO_A;
    REG_DMA1CNT = DMA_DST_FIXED | DMA_SRC_INC | DMA_REPEAT | DMA32 | DMA_SPECIAL | DMA_ENABLE;
    REG_DMA2SAD = (u32)mixB[half];
    REG_DMA2DAD = (u32)&REG_FIFO_B;
    REG_DMA2CNT = DMA_DST_FIXED | DMA_SRC_INC | DMA_REPEAT | DMA32 | DMA_SPECIAL | DMA_ENABLE;
}

static void restartLineDma(const u32 *lines) {
    REG_DMA0CNT = 0;
    *(vu32 *)&REG_BG1HOFS = lines[0];
    REG_DMA0SAD = (u32)&lines[1];
    REG_DMA0DAD = (u32)&REG_BG1HOFS;
    REG_DMA0CNT = 1 | DMA_DST_RELOAD | DMA_SRC_INC | DMA_REPEAT | DMA32 | DMA_HBLANK | DMA_ENABLE;
}

// Work for the CPU while it would otherwise wait for the next frame
static void churn(void) {
    u32 value = churned[0];
    for (int i = 0; i < 32; i++) {
        value = value * 1664525u + 1013904223u;
        churned[(value >> 23) & 511] ^= value;
    }
    churned[0] = value;
    churnSink = value;
}

int main(void) {
    // Faster cartridge access, as most games set
    REG_WAITCNT_FAST = 0x4317;
    for (int i = 0; i < 256; i++) sine[i] = (s16)(sinf(i * 6.2831853f / 256) * 16383);

    irqInit();
    setUpBackgrounds();
    setUpSprites();
    REG_DISPCNT = MODE_0 | BG0_ON | BG1_ON | BG2_ON | BG3_ON | OBJ_ON | OBJ_1D_MAP;

    startSound();
    irqSet(IRQ_HBLANK, onHBlank);
    irqEnable(IRQ_HBLANK);

    for (int time = 0;; time++) {
        int half = time & 1;
        moveSprites(time);
        bendLines(time, dmaLines[half]);
        mix(mixA[half ^ 1], mixB[half ^ 1]);

        // Busy until the next VBlank
        while (REG_VCOUNT >= 160) churn();
        while (REG_VCOUNT < 160) churn();

        restartSound(half ^ 1);
        restartLineDma(dmaLines[half]);
        frame = time;
        DMA3COPY(oam, OAM, DMA32 | (sizeof oam / 4));
        REG_BG0HOFS = 0;
        REG_BG0VOFS = 0;
        REG_BG3HOFS = time >> 2;
        REG_BG3VOFS = 0;
    }
}
