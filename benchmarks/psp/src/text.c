// The title along the top of the screen, in a small font of our own: each lit dot of a 5 by 7 letter is a square
// drawn by the graphics chip, over a dark, see-through band
#include <pspgu.h>
#include <psputils.h>
#include <string.h>
#include "text.h"

#define TITLE "RETROASSEMBLY PSP STRESS TEST"
#define DOT 2
#define ADVANCE (6 * DOT)
#define TOP 10
#define MAX_DOTS (sizeof(TITLE) * 35)

typedef struct {
    unsigned int color;
    short x, y, z, pad;
} Dot;
#define DOT_VERTEX (GU_COLOR_8888 | GU_VERTEX_16BIT | GU_TRANSFORM_2D)

// Only the letters the title needs; each row's five dots are the low five bits, the leftmost the highest
static const struct {
    char letter;
    unsigned char rows[7];
} font[] = {
    {'A', {0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11}}, {'B', {0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e}},
    {'E', {0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f}}, {'L', {0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f}},
    {'M', {0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11}}, {'O', {0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e}},
    {'P', {0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10}}, {'R', {0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11}},
    {'S', {0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e}}, {'T', {0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04}},
    {'Y', {0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04}},
};

static Dot __attribute__((aligned(16))) dots[MAX_DOTS * 2];
static Dot __attribute__((aligned(16))) band[2];
static int dotCount = 0;

void textBuild(void) {
    int length = (int)strlen(TITLE);
    int left = (480 - (length * ADVANCE - DOT)) / 2;
    for (int i = 0; i < length; i++) {
        for (unsigned int f = 0; f < sizeof(font) / sizeof(font[0]); f++) {
            if (font[f].letter != TITLE[i]) continue;
            for (int row = 0; row < 7; row++) {
                for (int column = 0; column < 5; column++) {
                    if (!(font[f].rows[row] & (0x10 >> column))) continue;
                    short x = left + i * ADVANCE + column * DOT, y = TOP + row * DOT;
                    dots[dotCount * 2] = (Dot){0xffffffff, x, y, 0, 0};
                    dots[dotCount * 2 + 1] = (Dot){0xffffffff, x + DOT, y + DOT, 0, 0};
                    dotCount++;
                }
            }
        }
    }
    band[0] = (Dot){0xa0000000, left - 8, TOP - 6, 0, 0};
    band[1] = (Dot){0xa0000000, left + length * ADVANCE + 6, TOP + 7 * DOT + 6, 0, 0};
    sceKernelDcacheWritebackRange(dots, sizeof(dots));
    sceKernelDcacheWritebackRange(band, sizeof(band));
}

void textDraw(void) {
    sceGuDisable(GU_DEPTH_TEST);
    sceGuDisable(GU_TEXTURE_2D);
    sceGuDisable(GU_LIGHTING);
    sceGuEnable(GU_BLEND);
    sceGuBlendFunc(GU_ADD, GU_SRC_ALPHA, GU_ONE_MINUS_SRC_ALPHA, 0, 0);
    sceGuDrawArray(GU_SPRITES, DOT_VERTEX, 2, 0, band);
    sceGuDisable(GU_BLEND);
    sceGuDrawArray(GU_SPRITES, DOT_VERTEX, dotCount * 2, 0, dots);
}

#ifdef SHOW_TIMING
// For tuning: a bar along the bottom, and a mark where it would reach at one frame's length
void textBar(unsigned int length, unsigned int mark) {
    Dot *bar = sceGuGetMemory(4 * sizeof(Dot));
    bar[0] = (Dot){0xff40ff40, 20, 250, 0, 0};
    bar[1] = (Dot){0xff40ff40, 20 + (short)(length > 440 ? 440 : length), 258, 0, 0};
    bar[2] = (Dot){0xff4040ff, 20 + mark, 246, 0, 0};
    bar[3] = (Dot){0xff4040ff, 22 + mark, 262, 0, 0};
    sceGuDrawArray(GU_SPRITES, DOT_VERTEX, 4, 0, bar);
}
#endif
