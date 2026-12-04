// RetroAssembly's PSP stress test: a steady, heavy load for measuring how well a device runs PSP games, in calm, soft
// colours and slow motion. Each frame renders a small lit scene into a texture, then a gently rippling landscape of
// lit, textured triangles that the CPU works out vertex by vertex, a ring of slowly turning rings, some wearing that
// texture and some of glass, and a swarm of faint glowing fireflies, as a demanding 3D game does. Its CPU keeps working until the next frame starts, never waiting idle,
// and it runs the same every frame, forever, so any ten seconds of it say the same thing about the device
#include <pspkernel.h>
#include <pspdisplay.h>
#include <pspge.h>
#include <pspgu.h>
#include <pspgum.h>
#include <psppower.h>
#include <psputils.h>
#include <pspmath.h>
#include <math.h>
#include "audio.h"
#include "callbacks.h"
#include "text.h"

PSP_MODULE_INFO("RA PSP STRESS TEST", 0, 1, 0);
PSP_MAIN_THREAD_ATTR(THREAD_ATTR_USER | THREAD_ATTR_VFPU);

#define BUF_WIDTH 512
#define SCR_WIDTH 480
#define SCR_HEIGHT 272
// The render target, a square texture drawn into every frame
#define TARGET_SIZE 256

// Squares on a side of the landscape: two triangles each, 4,608 in all
#ifndef GRID
#define GRID 48
#endif
// Rings around the landscape, 256 triangles each, and how many more are drawn into the texture
#ifndef RINGS
#define RINGS 16
#endif
#define RINGS_IN_TARGET 4
#define RING_MAJOR 16
#define RING_MINOR 8
#define FIREFLIES 128
#define LIGHTS 4
// The landscape's pattern, and its smaller copies for the distance
#define PATTERN_SIZE 128
#define PATTERN_LEVELS 5
#define GLOW_SIZE 32

typedef struct {
    float u, v;
    unsigned int color;
    float nx, ny, nz;
    float x, y, z;
} LitVertex;
#define LIT_VERTEX (GU_TEXTURE_32BITF | GU_COLOR_8888 | GU_NORMAL_32BITF | GU_VERTEX_32BITF | GU_TRANSFORM_3D)

typedef struct {
    float u, v;
    unsigned int color;
    float x, y, z;
} GlowVertex;
#define GLOW_VERTEX (GU_TEXTURE_32BITF | GU_COLOR_8888 | GU_VERTEX_32BITF | GU_TRANSFORM_3D)

static unsigned int __attribute__((aligned(16))) list[262144];
// The CPU writes one copy while the graphics chip draws the other
static LitVertex __attribute__((aligned(16))) ground[2][(GRID + 1) * (GRID + 1)];
static GlowVertex __attribute__((aligned(16))) fireflies[2][FIREFLIES * 2];
static unsigned short __attribute__((aligned(16))) strips[GRID][(GRID + 1) * 2];
static LitVertex __attribute__((aligned(16))) ring[(RING_MAJOR + 1) * (RING_MINOR + 1)];
static unsigned short __attribute__((aligned(16))) ringIndices[RING_MAJOR * RING_MINOR * 6];
// 128, 64, 32, 16 and 8 texels a side, one after another
static unsigned int __attribute__((aligned(16))) pattern[PATTERN_SIZE * PATTERN_SIZE * 4 / 3 + 64];
static unsigned int *patternLevels[PATTERN_LEVELS];
static unsigned int __attribute__((aligned(16))) glow[GLOW_SIZE * GLOW_SIZE];
static float busy[64];

static unsigned int rgba(float r, float g, float b, float a) {
    r = fminf(fmaxf(r, 0.0f), 1.0f);
    g = fminf(fmaxf(g, 0.0f), 1.0f);
    b = fminf(fmaxf(b, 0.0f), 1.0f);
    a = fminf(fmaxf(a, 0.0f), 1.0f);
    return ((unsigned int)(a * 255.0f) << 24) | ((unsigned int)(b * 255.0f) << 16) |
           ((unsigned int)(g * 255.0f) << 8) | (unsigned int)(r * 255.0f);
}

static unsigned int rgb(float r, float g, float b) {
    return rgba(r, g, b, 1.0f);
}

// A tiled pattern for the landscape, made here rather than drawn by anyone, with each smaller copy the average of
// the one before, so the distance stays smooth
static void makePattern(void) {
    unsigned int *level = pattern;
    for (int y = 0; y < PATTERN_SIZE; y++) {
        for (int x = 0; x < PATTERN_SIZE; x++) {
            int check = ((x >> 5) ^ (y >> 5)) & 1;
            float ripple = 0.5f + 0.5f * sinf((float)(x + y) * GU_PI / 32.0f);
            // Soft: large squares in two close, muted shades, a faint ripple, and edges only a little darker
            float r = check ? 0.62f : 0.57f + 0.03f * ripple;
            float g = check ? 0.65f : 0.61f + 0.03f * ripple;
            float b = check ? 0.70f : 0.68f;
            if ((x & 31) == 0 || (y & 31) == 0) r = g = b = 0.52f;
            level[y * PATTERN_SIZE + x] = rgb(r, g, b);
        }
    }
    patternLevels[0] = level;
    for (int i = 1, size = PATTERN_SIZE / 2; i < PATTERN_LEVELS; i++, size /= 2) {
        unsigned int *larger = level;
        level += size * size * 4;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                unsigned int sum[4] = {0, 0, 0, 0};
                for (int s = 0; s < 4; s++) {
                    unsigned int texel = larger[(y * 2 + (s >> 1)) * size * 2 + x * 2 + (s & 1)];
                    for (int c = 0; c < 4; c++) sum[c] += (texel >> (c * 8)) & 0xff;
                }
                level[y * size + x] = (sum[0] / 4) | (sum[1] / 4) << 8 | (sum[2] / 4) << 16 | (sum[3] / 4) << 24;
            }
        }
        patternLevels[i] = level;
    }
}

// A soft round glow for the fireflies, white, fading out in its alpha
static void makeGlow(void) {
    for (int y = 0; y < GLOW_SIZE; y++) {
        for (int x = 0; x < GLOW_SIZE; x++) {
            float dx = ((float)x + 0.5f) / GLOW_SIZE * 2.0f - 1.0f, dy = ((float)y + 0.5f) / GLOW_SIZE * 2.0f - 1.0f;
            float fade = fmaxf(1.0f - sqrtf(dx * dx + dy * dy), 0.0f);
            glow[y * GLOW_SIZE + x] = rgba(1.0f, 1.0f, 1.0f, fade * fade);
        }
    }
}

static void makeRing(void) {
    LitVertex *vertex = ring;
    for (int i = 0; i <= RING_MAJOR; i++) {
        float a = (float)i / RING_MAJOR * GU_PI * 2.0f;
        for (int j = 0; j <= RING_MINOR; j++) {
            float b = (float)j / RING_MINOR * GU_PI * 2.0f;
            float nx = cosf(a) * cosf(b), ny = sinf(b), nz = sinf(a) * cosf(b);
            vertex->u = (float)i / RING_MAJOR * 2.0f;
            vertex->v = (float)j / RING_MINOR;
            vertex->color = rgb(0.70f + 0.05f * cosf(a), 0.70f + 0.05f * sinf(a), 0.78f);
            vertex->nx = nx;
            vertex->ny = ny;
            vertex->nz = nz;
            vertex->x = cosf(a) * 0.6f + nx * 0.22f;
            vertex->y = ny * 0.22f;
            vertex->z = sinf(a) * 0.6f + nz * 0.22f;
            vertex++;
        }
    }
    unsigned short *index = ringIndices;
    for (int i = 0; i < RING_MAJOR; i++) {
        for (int j = 0; j < RING_MINOR; j++) {
            unsigned short a = i * (RING_MINOR + 1) + j, b = a + RING_MINOR + 1;
            *index++ = a;
            *index++ = b;
            *index++ = a + 1;
            *index++ = a + 1;
            *index++ = b;
            *index++ = b + 1;
        }
    }
}

static void makeStrips(void) {
    for (int row = 0; row < GRID; row++) {
        for (int column = 0; column <= GRID; column++) {
            strips[row][column * 2] = row * (GRID + 1) + column;
            strips[row][column * 2 + 1] = (row + 1) * (GRID + 1) + column;
        }
    }
}

// The CPU's main work: every vertex of the landscape, its height, its normal for lighting and its colour, worked out
// afresh, with the FPU and the VFPU, as a game animates water or cloth
static void moveGround(LitVertex *out, float time) {
    LitVertex *vertex = out;
    for (int row = 0; row <= GRID; row++) {
        float z = (float)(row - GRID / 2) * (16.0f / GRID);
        for (int column = 0; column <= GRID; column++) {
            float x = (float)(column - GRID / 2) * (16.0f / GRID);
            float a = 0.9f * x + 0.4f * time, b = 0.7f * z - 0.3f * time, c = 1.7f * (x + z) + 0.5f * time;
            float sa = sinf(a), ca = cosf(a), sb = sinf(b), cb = cosf(b);
            float sc = vfpu_sinf(c), cc = vfpu_cosf(c);
            float height = 0.6f * sa * cb + 0.25f * sc;
            float dx = 0.54f * ca * cb + 0.425f * cc;
            float dz = -0.42f * sa * sb + 0.425f * cc;
            float scale = 1.0f / sqrtf(dx * dx + 1.0f + dz * dz);
            vertex->u = x * 0.25f;
            vertex->v = z * 0.25f;
            float shade = (height + 0.85f) / 1.7f;
            vertex->color = rgb(0.72f + 0.12f * shade, 0.76f + 0.10f * shade, 0.84f - 0.04f * shade);
            vertex->nx = -dx * scale;
            vertex->ny = scale;
            vertex->nz = -dz * scale;
            vertex->x = x;
            vertex->y = height;
            vertex->z = z;
            vertex++;
        }
    }
    sceKernelDcacheWritebackRange(out, sizeof(ground[0]));
}

// Each faces the camera, which circles the landscape: its corners are along the camera's right and up
static void moveFireflies(GlowVertex *out, float time) {
    float orbit = time * 0.15f, rightX = cosf(orbit), rightZ = -sinf(orbit);
    for (int i = 0; i < FIREFLIES; i++) {
        float angle = (float)i * (GU_PI * 2.0f / FIREFLIES) * 3.0f + time * 0.2f;
        float radius = 3.0f + 1.2f * vfpu_sinf((float)i * 0.37f + time * 0.25f);
        float x = vfpu_cosf(angle) * radius, z = vfpu_sinf(angle) * radius;
        float y = 1.4f + 0.6f * vfpu_cosf((float)i * 0.21f + time * 0.5f);
        float size = 0.16f + 0.05f * vfpu_sinf((float)i + time * 0.8f);
        // Faint, warm and soft-edged, so the glows add only a little light
        unsigned int color = rgb(0.42f, 0.38f + 0.04f * vfpu_sinf((float)i * 0.7f), 0.32f + 0.03f * vfpu_cosf((float)i));
        out[i * 2] = (GlowVertex){0.0f, 0.0f, color, x - rightX * size, y + size, z - rightZ * size};
        out[i * 2 + 1] = (GlowVertex){1.0f, 1.0f, color, x + rightX * size, y - size, z + rightZ * size};
    }
    sceKernelDcacheWritebackRange(out, sizeof(fireflies[0]));
}

// What the CPU does while it waits for the next frame, as a game's would: more of the same arithmetic, never idle
static void busyWork(void) {
    for (int i = 0; i < 64; i++) busy[i] = busy[i] * 0.99f + vfpu_sinf(busy[i] + (float)i) * 0.01f;
}

static void setLights(float time) {
    static const unsigned int colors[LIGHTS] = {0xffd0e8ff, 0xffffe0c8, 0xffc8ffd8, 0xffffd0f0};
    sceGuEnable(GU_LIGHTING);
    for (int i = 0; i < LIGHTS; i++) {
        float angle = time * 0.3f + (float)i * GU_PI * 0.5f;
        ScePspFVector3 position = {cosf(angle) * 5.0f, 3.0f + (float)i * 0.5f, sinf(angle) * 5.0f};
        sceGuEnable(GU_LIGHT0 + i);
        sceGuLight(i, GU_POINTLIGHT, GU_DIFFUSE_AND_SPECULAR, &position);
        sceGuLightColor(i, GU_DIFFUSE, colors[i]);
        sceGuLightColor(i, GU_SPECULAR, 0xff404040);
        sceGuLightAtt(i, 0.5f, 0.04f, 0.003f);
    }
    sceGuAmbient(0xff505050);
    sceGuColorMaterial(GU_AMBIENT | GU_DIFFUSE | GU_SPECULAR);
    sceGuSpecular(16.0f);
}

static void drawRing(int i, int count, float time, float radius, float height) {
    float angle = (float)i / count * GU_PI * 2.0f + time * 0.15f;
    ScePspFVector3 position = {cosf(angle) * radius, height + 0.3f * sinf(time * 0.6f + (float)i), sinf(angle) * radius};
    ScePspFVector3 turn = {time * 0.35f + (float)i, time * 0.25f + (float)i * 0.5f, time * 0.4f};
    sceGumMatrixMode(GU_MODEL);
    sceGumLoadIdentity();
    sceGumTranslate(&position);
    sceGumRotateXYZ(&turn);
    sceGumDrawArray(GU_TRIANGLES, LIT_VERTEX | GU_INDEX_16BIT, RING_MAJOR * RING_MINOR * 6, ringIndices, ring);
}

static void usePattern(void) {
    sceGuTexMode(GU_PSM_8888, PATTERN_LEVELS - 1, 0, 0);
    for (int i = 0, size = PATTERN_SIZE; i < PATTERN_LEVELS; i++, size /= 2) {
        sceGuTexImage(i, size, size, size, patternLevels[i]);
    }
    sceGuTexLevelMode(GU_TEXTURE_AUTO, 0.0f);
    sceGuTexFilter(GU_LINEAR_MIPMAP_LINEAR, GU_LINEAR);
}

static void useTexture(int size, const void *texels) {
    sceGuTexMode(GU_PSM_8888, 0, 0, 0);
    sceGuTexImage(0, size, size, size, texels);
    sceGuTexFilter(GU_LINEAR, GU_LINEAR);
}

int main(void) {
    setupCallbacks();
    // The fastest clock, as demanding games set it
    scePowerSetClockFrequency(333, 333, 166);
    audioStart();

    makePattern();
    makeGlow();
    makeRing();
    makeStrips();
    textBuild();
    sceKernelDcacheWritebackAll();

    void *frame = guGetStaticVramBuffer(BUF_WIDTH, SCR_HEIGHT, GU_PSM_8888);
    void *shown = guGetStaticVramBuffer(BUF_WIDTH, SCR_HEIGHT, GU_PSM_8888);
    void *depth = guGetStaticVramBuffer(BUF_WIDTH, SCR_HEIGHT, GU_PSM_4444);
    void *target = guGetStaticVramBuffer(TARGET_SIZE, TARGET_SIZE, GU_PSM_8888);
    void *targetDepth = guGetStaticVramBuffer(TARGET_SIZE, TARGET_SIZE, GU_PSM_4444);
    void *targetTexture = (char *)sceGeEdramGetAddr() + (unsigned int)target;

    sceGuInit();
    sceGuStart(GU_DIRECT, list);
    sceGuDrawBuffer(GU_PSM_8888, frame, BUF_WIDTH);
    sceGuDispBuffer(SCR_WIDTH, SCR_HEIGHT, shown, BUF_WIDTH);
    sceGuDepthBuffer(depth, BUF_WIDTH);
    sceGuOffset(2048 - (SCR_WIDTH / 2), 2048 - (SCR_HEIGHT / 2));
    sceGuViewport(2048, 2048, SCR_WIDTH, SCR_HEIGHT);
    sceGuDepthRange(65535, 0);
    sceGuScissor(0, 0, SCR_WIDTH, SCR_HEIGHT);
    sceGuEnable(GU_SCISSOR_TEST);
    sceGuDepthFunc(GU_GEQUAL);
    sceGuEnable(GU_DEPTH_TEST);
    sceGuFrontFace(GU_CW);
    sceGuShadeModel(GU_SMOOTH);
    sceGuDisable(GU_CULL_FACE);
    sceGuEnable(GU_TEXTURE_2D);
    sceGuEnable(GU_CLIP_PLANES);
    sceGuClearColor(0xff000000);
    sceGuClearDepth(0);
    sceGuClear(GU_COLOR_BUFFER_BIT | GU_DEPTH_BUFFER_BIT);
    sceGuFinish();
    sceGuSync(GU_SYNC_FINISH, GU_SYNC_WHAT_DONE);

    sceDisplayWaitVblankStart();
    sceGuDisplay(GU_TRUE);

    int current = 0;
    float time = 0.0f;
    moveGround(ground[current], time);
    moveFireflies(fireflies[current], time);
    unsigned int vcount = sceDisplayGetVcount();
#ifdef SHOW_TIMING
    unsigned int started = sceKernelGetSystemTimeLow(), worked = 0;
#endif

    while (running()) {
        sceGuStart(GU_DIRECT, list);

        // A small scene drawn into a texture, as games draw reflections, screens and menus
        sceGuDrawBufferList(GU_PSM_8888, target, TARGET_SIZE);
        sceGuDepthBuffer(targetDepth, TARGET_SIZE);
        sceGuOffset(2048 - (TARGET_SIZE / 2), 2048 - (TARGET_SIZE / 2));
        sceGuViewport(2048, 2048, TARGET_SIZE, TARGET_SIZE);
        sceGuScissor(0, 0, TARGET_SIZE, TARGET_SIZE);
        sceGuClearColor(0xffe8c890);
        sceGuClearDepth(0);
        sceGuClear(GU_COLOR_BUFFER_BIT | GU_DEPTH_BUFFER_BIT);
        sceGuEnable(GU_DEPTH_TEST);
        sceGuDepthMask(GU_FALSE);
        sceGuDisable(GU_BLEND);
        sceGuEnable(GU_TEXTURE_2D);
        sceGuTexFunc(GU_TFX_MODULATE, GU_TCC_RGB);
        sceGuTexWrap(GU_REPEAT, GU_REPEAT);
        sceGuTexScale(1.0f, 1.0f);
        sceGuTexOffset(0.0f, 0.0f);
        sceGumMatrixMode(GU_PROJECTION);
        sceGumLoadIdentity();
        sceGumPerspective(60.0f, 1.0f, 0.5f, 50.0f);
        sceGumMatrixMode(GU_VIEW);
        sceGumLoadIdentity();
        {
            ScePspFVector3 eye = {0.0f, 1.5f, 3.2f}, center = {0.0f, 0.0f, 0.0f}, up = {0.0f, 1.0f, 0.0f};
            sceGumLookAt(&eye, &center, &up);
        }
        setLights(time);
        usePattern();
        for (int i = 0; i < RINGS_IN_TARGET; i++) drawRing(i, RINGS_IN_TARGET, time * 2.0f, 1.0f, 0.0f);

        // The main scene, into the frame
        sceGuDrawBufferList(GU_PSM_8888, frame, BUF_WIDTH);
        sceGuDepthBuffer(depth, BUF_WIDTH);
        sceGuOffset(2048 - (SCR_WIDTH / 2), 2048 - (SCR_HEIGHT / 2));
        sceGuViewport(2048, 2048, SCR_WIDTH, SCR_HEIGHT);
        sceGuScissor(0, 0, SCR_WIDTH, SCR_HEIGHT);
        sceGuClearColor(0xff6c5850);
        sceGuClearDepth(0);
        sceGuClear(GU_COLOR_BUFFER_BIT | GU_DEPTH_BUFFER_BIT);
        sceGumMatrixMode(GU_PROJECTION);
        sceGumLoadIdentity();
        sceGumPerspective(60.0f, (float)SCR_WIDTH / SCR_HEIGHT, 0.5f, 100.0f);
        sceGumMatrixMode(GU_VIEW);
        sceGumLoadIdentity();
        {
            float orbit = time * 0.15f;
            ScePspFVector3 eye = {sinf(orbit) * 9.0f, 5.0f, cosf(orbit) * 9.0f};
            ScePspFVector3 center = {0.0f, 0.6f, 0.0f}, up = {0.0f, 1.0f, 0.0f};
            sceGumLookAt(&eye, &center, &up);
        }
        sceGumMatrixMode(GU_MODEL);
        sceGumLoadIdentity();
        for (int row = 0; row < GRID; row++) {
            sceGumDrawArray(GU_TRIANGLE_STRIP, LIT_VERTEX | GU_INDEX_16BIT, (GRID + 1) * 2, strips[row], ground[current]);
        }

        // Half the rings wear the texture just drawn; the other half are glass, blended with fixed factors
        sceGuTexFlush();
        useTexture(TARGET_SIZE, targetTexture);
        for (int i = 0; i < RINGS; i += 2) drawRing(i, RINGS, time, 4.6f, 1.3f);
        sceGuDisable(GU_TEXTURE_2D);
        sceGuEnable(GU_BLEND);
        sceGuBlendFunc(GU_ADD, GU_FIX, GU_FIX, 0x00909090, 0x00707070);
        for (int i = 1; i < RINGS; i += 2) drawRing(i, RINGS, time, 4.6f, 1.3f);

        // Fireflies: textured sprites in three dimensions, added to what's behind them without hiding it
        sceGuDisable(GU_LIGHTING);
        sceGuEnable(GU_TEXTURE_2D);
        useTexture(GLOW_SIZE, glow);
        sceGuTexFunc(GU_TFX_MODULATE, GU_TCC_RGBA);
        sceGuTexWrap(GU_CLAMP, GU_CLAMP);
        sceGuBlendFunc(GU_ADD, GU_SRC_ALPHA, GU_FIX, 0, 0x00ffffff);
        sceGuDepthMask(GU_TRUE);
        sceGumMatrixMode(GU_MODEL);
        sceGumLoadIdentity();
        sceGumDrawArray(GU_SPRITES, GLOW_VERTEX, FIREFLIES * 2, 0, fireflies[current]);
        sceGuDepthMask(GU_FALSE);

        textDraw();
#ifdef SHOW_TIMING
        // How much of a frame (the line) the work took (the bar)
        textBar(worked * 400 / 16683, 400);
#endif
        sceGuFinish();

        // While the graphics chip draws this frame, the CPU works out the next
        int next = current ^ 1;
        time += 1.0f / 60.0f;
        moveGround(ground[next], time);
        moveFireflies(fireflies[next], time);
        sceGuSync(GU_SYNC_FINISH, GU_SYNC_WHAT_DONE);
#ifdef SHOW_TIMING
        worked = sceKernelGetSystemTimeLow() - started;
#endif

        // Then keeps working until the next frame starts, and shows this one from then
        while (sceDisplayGetVcount() == vcount) busyWork();
        vcount = sceDisplayGetVcount();
#ifdef SHOW_TIMING
        started = sceKernelGetSystemTimeLow();
#endif
        frame = sceGuSwapBuffers();
        current = next;
    }

    audioStop();
    sceGuTerm();
    sceKernelExitGame();
    return 0;
}
