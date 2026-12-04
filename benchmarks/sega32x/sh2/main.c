// The SH-2s' half of RetroAssembly's 32X stress test. Both SH-2s draw a moving plasma into the 32X's frame buffer,
// 256 colours a pixel (a value every two pixels), the master the top half and the slave the bottom, each value worked
// out from three waves, in time for every frame; then the master swaps the frame buffers in the vertical blank, turns
// the palette, and keeps the PWM sound fed. Neither ever waits idle: while waiting for the other or for the swap they
// work out more waves. The 68000's half (../md/main.c) starts them and gives them the 32X's video
#include <stdint.h>

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef int32_t s32;

// The 32X's registers, frame buffer and palette, as the SH-2s see them, bypassing the cache
#define COMM ((volatile u16 *)0x20004020)
#define BITMAP_MODE (*(volatile u16 *)0x20004100)
#define FB_CONTROL (*(volatile u16 *)0x2000410A)
#define PALETTE ((volatile u16 *)0x20004200)
#define FRAMEBUFFER ((volatile u32 *)0x24000000)
#define PWM_CONTROL (*(volatile u16 *)0x20004030)
#define PWM_CYCLE (*(volatile u16 *)0x20004032)
#define PWM_LEFT (*(volatile u16 *)0x20004034)
#define PWM_RIGHT (*(volatile u16 *)0x20004036)

#define WIDTH 320
#define TOP 24 // the lines above are left to the 68000's text
#define HALF 100
#define PWM_RANGE 1047 // 23.01 MHz / 1047: about 22 kHz

// What each SH-2 keeps for itself
typedef struct {
    u8 wave[256];
    u8 diagonal[768]; // a wave three times over, so it can be read from any start without wrapping
    u8 columns[WIDTH];
    u32 spare;        // what the waiting work works out
} Cpu;

static Cpu master, slave;
static u16 basePalette[256];

static s32 sine(u32 i) {
    i &= 255;
    s32 v = (s32)((i & 127) * (128 - (i & 127)) >> 5); // 0 to 128
    return i < 128 ? v : -v;
}

static void makeWaves(Cpu *cpu) {
    for (u32 i = 0; i < 256; i++) cpu->wave[i] = (u8)(64 + sine(i) / 2);
    for (u32 i = 0; i < 768; i++) cpu->diagonal[i] = (u8)(64 + sine(i * 2) / 3);
}

// --- PWM sound, from the master: a slow arpeggio of two square waves, one each side ---

static u32 pwmPhase[2], pwmSamples;

static void pwmFeed(void) {
    static const u16 steps[8] = { 24, 27, 30, 32, 36, 40, 45, 48 };
    while (!(PWM_LEFT & 0x8000) || !(PWM_RIGHT & 0x8000)) {
        u32 step = steps[(pwmSamples >> 12) & 7];
        pwmPhase[0] += step;
        pwmPhase[1] += step * 3 / 2;
        pwmSamples++;
        if (!(PWM_LEFT & 0x8000)) PWM_LEFT = (pwmPhase[0] & 0x800) ? PWM_RANGE / 2 + 120 : PWM_RANGE / 2 - 120;
        if (!(PWM_RIGHT & 0x8000)) PWM_RIGHT = (pwmPhase[1] & 0x800) ? PWM_RANGE / 2 + 120 : PWM_RANGE / 2 - 120;
    }
}

// Work while waiting: more waves, a few hundred cycles at a time
static void spareWork(Cpu *cpu, int feed) {
    u32 sum = cpu->spare;
    for (u32 i = 0; i < 64; i++) sum = sum * 33 + cpu->diagonal[(sum >> 8) % 768];
    cpu->spare = sum;
    if (feed) pwmFeed();
}

// One frame of the plasma, lines first to first + HALF - 1; t moves it on slowly, so nothing on screen flashes
static void draw(Cpu *cpu, u32 first, u32 t, int feed) {
    for (u32 x = 0; x < WIDTH; x++) cpu->columns[x] = (u8)(cpu->wave[(x + t * 2) & 255] + cpu->wave[((x >> 1) - t) & 255]);
    for (u32 y = first; y < first + HALF; y++) {
        u8 across = cpu->wave[(y * 2 + t * 3) & 255];
        const u8 *columns = cpu->columns;
        const u8 *diagonal = cpu->diagonal + ((y + t) & 255);
        volatile u32 *out = FRAMEBUFFER + (0x200 + y * WIDTH) / 4;
        // Two pixels a value, which the smooth waves hardly show, so a frame's work fits in a frame
        for (u32 x = 0; x < WIDTH; x += 4) {
            u32 a = (u8)(columns[x] + across + diagonal[x]) | 1;
            u32 b = (u8)(columns[x + 2] + across + diagonal[x + 2]) | 1;
            *out++ = (a * 0x0101 << 16) | (b * 0x0101);
        }
        if (feed && (y & 3) == 0) pwmFeed();
    }
}

static void waitForGo(void) {
    while (COMM[6] != 0x474F) {}
}

// The frame buffer the SH-2s see is the one not shown: give it its line table and a blank band for the text
static void prepareBuffer(void) {
    volatile u16 *lines = (volatile u16 *)FRAMEBUFFER;
    for (u32 y = 0; y < 256; y++) lines[y] = (u16)(0x100 + (y < 224 ? y : 223) * (WIDTH / 2));
    for (u32 i = 0; i < TOP * WIDTH / 4; i++) FRAMEBUFFER[0x200 / 4 + i] = 0;
}

static void swapBuffers(Cpu *cpu, int feed) {
    u16 shown = FB_CONTROL & 1;
    FB_CONTROL = shown ^ 1; // takes effect at the next vertical blank
    while ((FB_CONTROL & 1) == shown) spareWork(cpu, feed);
}

void master_main(void) {
    makeWaves(&master);
    // Colours: a loop of hues; one band in eight is drawn over the Genesis' layers, the rest under
    for (u32 i = 0; i < 256; i++) {
        // deep colours under the Genesis' layers; the band drawn over them bright
        int over = ((i >> 4) & 7) == 7;
        s32 r = over ? 13 + sine(i) / 14 : 11 + sine(i) / 13, g = over ? 12 + sine(i + 85) / 14 : 6 + sine(i + 85) / 22,
            b = over ? 16 + sine(i + 170) / 14 : 15 + sine(i + 170) / 13;
        basePalette[i] = (u16)((over ? 0x8000 : 0) | (b << 10) | (g << 5) | r);
    }
    COMM[7] = 0;
    waitForGo();
    BITMAP_MODE = 0; // blank while both buffers are set up
    prepareBuffer();
    swapBuffers(&master, 0);
    prepareBuffer();
    PALETTE[0] = 0;
    for (u32 i = 1; i < 256; i++) PALETTE[i] = basePalette[i];
    PWM_CYCLE = PWM_RANGE;
    PWM_CONTROL = 0x0105; // left from the left channel, right from the right
    BITMAP_MODE = 1;      // 256 colours a pixel, under the Genesis' layers but for the colours that say otherwise

    COMM[7] = 1; // the slave may draw frame 0
    for (u32 t = 0;; t++) {
        draw(&master, TOP, t >> 1, 1);
        while (COMM[5] != (u16)(t + 1)) spareWork(&master, 1);
        swapBuffers(&master, 1);
        for (u32 i = 1; i < 256; i++) PALETTE[i] = basePalette[(i + (t >> 2)) & 255];
        COMM[7] = (u16)(t + 2);
    }
}

void slave_main(void) {
    makeWaves(&slave);
    waitForGo();
    for (u32 t = 0;; t++) {
        while (COMM[7] != (u16)(t + 1)) spareWork(&slave, 0);
        draw(&slave, TOP + HALF, t >> 1, 0);
        COMM[5] = (u16)(t + 1);
    }
}
