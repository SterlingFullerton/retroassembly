// RetroAssembly's N64 stress test: a steady, heavy load for measuring how well a device runs N64 games. Each frame
// draws a lit, rolling landscape of 512 z-buffered, shaded and textured triangles under a sky, a hundred or so
// textured things over it, each a piece of drawing of its own as a game's are, works out every vertex
// (height, normal, light, colour and distance haze) on the CPU, and reads part of the last frame and its depth buffer
// back, as many games do for their effects. That fits in a 30 fps frame, as most N64 games run, with the rest of the
// frame kept busy. It does the same work every frame, forever, so any ten seconds of it say the same thing about the
// device
#include <libdragon.h>
#include <math.h>
#include <stdio.h>
#include "rdp.h"

#define WIDTH 320
#define HEIGHT 240
// Squares on a side of the landscape: two triangles each
#define GRID GRID_SIZE
#ifndef GRID_SIZE
#define GRID_SIZE 12
#endif
// Where the landscape is, ahead of the camera, and how far it reaches
#define NEAR 0.25f
#define FAR 5.0f

static rdp_vertex_t ground[GRID + 1][GRID + 1];
// Each corner's place on the land and its height, worked out once a frame; its slope comes from its neighbours'
static float land_x[GRID + 1][GRID + 1], land_z[GRID + 1], land_h[GRID + 1][GRID + 1];

// Textures, 32 texels a side: grass, rock, sand and water for the land, and four for the things over it. The water's is
// painted afresh every frame, as a game's moving textures are
#define TEXTURE 32
#define TEXTURES 8
static uint16_t textures[TEXTURES][TEXTURE * TEXTURE] __attribute__((aligned(64)));
// Things drawn over the land, each a square with a texture of its own, as a game's coins, trees and characters are:
// each change of texture is a separate piece of drawing for the emulator
#ifndef THINGS
#define THINGS 264
#endif

// The sky's colour at the horizon, which distant land fades into
static const float haze[3] = {0.72f, 0.80f, 0.92f};

static float clampf(float value, float low, float high) {
    return value < low ? low : (value > high ? high : value);
}

// A quick sine: the C library's is far too slow for thousands of calls a frame on the console's processor
static float fast_sin(float x) {
    // Into -pi..pi, then a parabola corrected towards the curve, close to a thousandth everywhere
    const float tau = 6.2831853f, inv_tau = 0.15915494f;
    float turns = x * inv_tau;
    int whole = (int)turns;
    if (turns < whole) {
        whole--;
    }
    x = (turns - whole - 0.5f) * -tau;
    const float y = 1.2732395f * x - 0.40528473f * x * fabsf(x);
    return 0.225f * (y * fabsf(y) - y) + y;
}

static float fast_cos(float x) { return fast_sin(x + 1.5707963f); }

static float height_at(float x, float z, float time) {
    return 0.22f * fast_sin(x * 2.1f + time * 0.6f) * fast_cos(z * 1.3f - time * 0.4f) +
           0.10f * fast_sin(x * 5.3f - z * 2.2f + time) + 0.05f * fast_cos(z * 6.1f + x * 1.7f);
}

// The land's colour by height: water, sand, grass, rock, then snow
static void land_colour(float height, float colour[3]) {
    static const float stops[][4] = {
        {-0.30f, 0.10f, 0.28f, 0.55f}, {-0.08f, 0.20f, 0.45f, 0.70f}, {-0.04f, 0.80f, 0.74f, 0.50f},
        {0.02f, 0.30f, 0.62f, 0.25f},  {0.16f, 0.20f, 0.45f, 0.18f},  {0.24f, 0.45f, 0.42f, 0.40f},
        {0.32f, 0.95f, 0.96f, 0.98f},
    };
    const int count = sizeof(stops) / sizeof(stops[0]);
    if (height <= stops[0][0]) {
        colour[0] = stops[0][1]; colour[1] = stops[0][2]; colour[2] = stops[0][3];
        return;
    }
    for (int i = 1; i < count; i++) {
        if (height <= stops[i][0]) {
            float t = (height - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
            for (int c = 0; c < 3; c++) {
                colour[c] = stops[i - 1][c + 1] + (stops[i][c + 1] - stops[i - 1][c + 1]) * t;
            }
            return;
        }
    }
    colour[0] = stops[count - 1][1]; colour[1] = stops[count - 1][2]; colour[2] = stops[count - 1][3];
}

static void place(float time) {
    // The sun, from the upper left and a little behind
    const float light[3] = {-0.48f, 0.80f, -0.36f};
    const float step = 1.0f / GRID;
    for (int row = 0; row <= GRID; row++) {
        // Rows from far (0) to near: the land scrolls towards the camera as time goes by
        const float depth = FAR - (FAR - NEAR) * row * step;
        land_z[row] = depth + time * 0.5f;
        for (int column = 0; column <= GRID; column++) {
            // A little off the middle, so no column of corners falls straight down the screen: the graphics chip's emulator
            // drops some triangles with an edge exactly upright or level (see rdp.c)
            land_x[row][column] = (column * step - 0.5f + 0.0137f) * 2.6f * (depth * 0.55f + 0.4f);
            land_h[row][column] = height_at(land_x[row][column], land_z[row], time);
        }
    }
    for (int row = 0; row <= GRID; row++) {
        const float depth = FAR - (FAR - NEAR) * row * step;
        const float z = land_z[row];
        const int ahead = row > 0 ? row - 1 : row, behind = row < GRID ? row + 1 : row;
        for (int column = 0; column <= GRID; column++) {
            const float x = land_x[row][column];
            const int left = column > 0 ? column - 1 : column, right = column < GRID ? column + 1 : column;
            // Low and level close to the camera, so the land always runs off the bottom of the screen
            const float rise = clampf((depth - NEAR) / 0.9f, 0, 1);
            const float natural = land_h[row][column];
            float height = natural * rise - 0.12f * (1 - rise);
            const float water = -0.08f;
            // Water ripples a little, as water does
            const float surface =
                height < water ? water + 0.008f * fast_sin(x * 9.0f + time * 2.0f) * fast_cos(z * 7.0f) : height;
            // The normal, from the slope between the neighbouring corners, then lit by the sun with some light from the sky
            const float dx = (land_h[row][right] - land_h[row][left]) / (land_x[row][right] - land_x[row][left]);
            const float dz = (land_h[ahead][column] - land_h[behind][column]) / (land_z[ahead] - land_z[behind]);
            float nx = -dx, ny = 1, nz = -dz;
            const float length = sqrtf(nx * nx + ny * ny + nz * nz);
            nx /= length; ny /= length; nz /= length;
            const float sun = clampf(nx * light[0] + ny * light[1] + nz * light[2], 0, 1);
            const float lit = height < water ? 0.85f : 0.35f + 0.75f * sun;
            float colour[3];
            land_colour(height, colour);
            // Haze with distance, into the sky's colour at the horizon
            const float fog = clampf((depth - NEAR) / (FAR - NEAR), 0, 1);
            const float mist = fog * fog;
            rdp_vertex_t *vertex = &ground[row][column];
            // A simple perspective, the camera above the land and looking a little down along it
            vertex->x = WIDTH / 2 + x / depth * WIDTH * 0.42f;
            vertex->y = HEIGHT * 0.36f - (surface - 0.55f) / depth * HEIGHT * 0.62f;
            // Depths kept clear of both ends of the depth buffer's range: a triangle the graphics chip's emulator works out
            // as reaching past either is cut away whole, leaving a hole
            vertex->z = 0.1f + 0.8f * fog;
            vertex->r = clampf(colour[0] * lit * (1 - mist) + haze[0] * mist, 0, 1);
            vertex->g = clampf(colour[1] * lit * (1 - mist) + haze[1] * mist, 0, 1);
            vertex->b = clampf(colour[2] * lit * (1 - mist) + haze[2] * mist, 0, 1);
            vertex->a = 1.0f;
            // The texture repeats every two squares of the land
            vertex->s = column * (TEXTURE / 2.0f);
            vertex->t = row * (TEXTURE / 2.0f);
        }
    }
}

static uint16_t texel(int r, int g, int b) {
    return (uint16_t)((r << 11) | (g << 6) | (b << 1) | 1);
}

// A texture of one colour, mottled, with a pattern over it: bright enough that the land's shade shows through
static void paint(uint16_t *texels, int kind, int phase) {
    static const int base[TEXTURES][3] = {
        {22, 28, 18}, {26, 25, 24}, {30, 29, 22}, {18, 24, 31}, {31, 26, 8}, {30, 12, 10}, {12, 28, 14}, {28, 28, 31},
    };
    for (int y = 0; y < TEXTURE; y++) {
        for (int x = 0; x < TEXTURE; x++) {
            // A cheap scramble of the place, the same every frame
            int noise = ((x * 7 + y * 13 + kind * 5) ^ (x * y + phase)) & 7;
            int mark = 0;
            if (kind == 3) {
                mark = ((x + y + phase) & 15) < 3 ? 6 : 0;
            } else if (kind >= 4) {
                const int dx = x - TEXTURE / 2, dy = y - TEXTURE / 2;
                mark = dx * dx + dy * dy < 150 ? 0 : -10;
            }
            int colour[3];
            for (int c = 0; c < 3; c++) {
                int value = base[kind][c] - 3 + noise / 2 + mark;
                colour[c] = value < 0 ? 0 : (value > 31 ? 31 : value);
            }
            texels[y * TEXTURE + x] = texel(colour[0], colour[1], colour[2]);
        }
    }
    data_cache_hit_writeback(texels, TEXTURE * TEXTURE * 2);
}

// The things over the land: each on a path of its own round the sky, some larger than others, each a rectangle with a
// texture of its own. A rectangle costs the console next to nothing to ask for, and the emulator a piece of drawing
static void things(float time) {
    for (int index = 0; index < THINGS; index++) {
        const float turn = time * (0.25f + (index % 7) * 0.05f) + index * 0.53f;
        const float size = 5.0f + ((index * 37) % 9);
        const float x = WIDTH / 2 + fast_sin(turn) * (30.0f + (index % 11) * 11.0f);
        const float y = HEIGHT * 0.42f + fast_cos(turn * 1.3f + index) * (12.0f + (index % 5) * 8.0f);
        // A change of texture, and of how it's smoothed, for each
        rdp_mode_textured_flat(textures[4 + index % 4], index & 1);
        rdp_texture_rectangle(x - size, y - size, x + size, y + size);
    }
}

// The sky, painted in bands from deep blue at the top of the screen to pale at the horizon, behind everything
static uint16_t rgba16(float r, float g, float b) {
    return (uint16_t)(((uint16_t)(r * 31) << 11) | ((uint16_t)(g * 31) << 6) | ((uint16_t)(b * 31) << 1) | 1);
}

static void sky(void) {
    const float top[3] = {0.20f, 0.38f, 0.72f};
    const int band = 6;
    // Below the hills' horizon, deep water's colour, so a crack the emulator leaves between triangles doesn't show
    const int horizon = HEIGHT / 2;
    rdp_fill(0, horizon, WIDTH - 1, HEIGHT - 1, rgba16(0.16f, 0.36f, 0.62f));
    for (int y = 0; y < horizon; y += band) {
        const float t = clampf((float)y / (HEIGHT * 0.6f), 0, 1);
        rdp_fill(0, y, WIDTH - 1, y + band - 1,
                 rgba16(top[0] + (haze[0] - top[0]) * t, top[1] + (haze[1] - top[1]) * t, top[2] + (haze[2] - top[2]) * t));
    }
}

int main(void) {
    display_init(RESOLUTION_320x240, DEPTH_16_BPP, 3, GAMMA_NONE, FILTERS_RESAMPLE);
    // All 240 lines shown, not the usual 237: at an emulator's 320x240 the picture then fills the screen exactly, where
    // 237 lines are fitted to it with a strip of black right and below. Half-lines 35 to 515 of the 525
    *(volatile uint32_t *)0xA4400028 = (35 << 16) | 515;
    static uint16_t depth[WIDTH * HEIGHT] __attribute__((aligned(64)));

    for (int kind = 0; kind < TEXTURES; kind++) {
        paint(textures[kind], kind, 0);
    }

    uint32_t seen = 0;
    volatile float spare = 1.0f;
    surface_t *frame = display_get();
    while (true) {
        // Moves by the clock, not by frames drawn, so it goes at the same speed however fast the console draws
        const float time = (float)(get_ticks_us() / 1000) / 1000.0f;
        rdp_begin();
        rdp_target(frame->buffer, depth, WIDTH, HEIGHT);
        // The colour read back from the last frame decides this one's clear colour, so the reading is used, not left out
        rdp_clear((uint16_t)(((4 + (seen & 1)) << 11) | (8 << 6) | (16 << 1) | 1));
        sky();
        // The water's texture, moving
        paint(textures[3], 3, (int)(time * 12.0f));
#ifdef SHOW_FPS
        static uint32_t t_place, t_tri, t_run, t_read;
        uint64_t t0 = get_ticks_us();
#endif
        place(time);
#ifdef SHOW_FPS
        uint64_t t1 = get_ticks_us();
#endif
        for (int row = 0; row < GRID; row++) {
            // Each row of the land in a texture of its own, turn about, smoothed
            rdp_mode_textured_depth(textures[row & 3], 1);
            for (int column = 0; column < GRID; column++) {
                rdp_triangle(&ground[row][column], &ground[row][column + 1], &ground[row + 1][column]);
                rdp_triangle(&ground[row + 1][column], &ground[row][column + 1], &ground[row + 1][column + 1]);
            }
        }
        things(time);
#ifdef SHOW_FPS
        uint64_t t2 = get_ticks_us();
#endif
        rdp_run();
#ifdef SHOW_FPS
        uint64_t t3 = get_ticks_us();
#endif

        // Reading the picture and the depth buffer back, which has an emulator copy them out of the graphics chip
        uint16_t *pixels = frame->buffer;
        data_cache_hit_invalidate(pixels, WIDTH * HEIGHT * 2);
        data_cache_hit_invalidate(depth, WIDTH * HEIGHT * 2);
        seen = 0;
        for (int y = 0; y < HEIGHT; y += 16) {
            for (int x = 0; x < WIDTH; x += 16) {
                seen += pixels[y * WIDTH + x] ^ depth[y * WIDTH + x];
            }
        }

#ifdef SHOW_FPS
        uint64_t t4 = get_ticks_us();
        t_place = t1 - t0; t_tri = t2 - t1; t_run = t3 - t2; t_read = t4 - t3;
#endif
        graphics_draw_text(frame, 16, 12, "RETROASSEMBLY N64 STRESS TEST");
#ifdef SHOW_FPS
        // Frames the console finished each second, for tuning how much it draws
        static uint64_t counted_since = 0;
        static int counted = 0, shown = 0;
        counted++;
        if (get_ticks_ms() - counted_since >= 1000) {
            shown = counted;
            counted = 0;
            counted_since = get_ticks_ms();
        }
        char fps[32];
        char fps2[64];
        snprintf(fps2, sizeof fps2, "P%lu T%lu R%lu B%lu", (unsigned long)t_place / 100, (unsigned long)t_tri / 100,
                 (unsigned long)t_run / 100, (unsigned long)t_read / 100);
        graphics_draw_text(frame, 16, 206, fps2);
        snprintf(fps, sizeof fps, "%d FPS", shown);
        graphics_draw_text(frame, 16, 222, fps);
#endif
        display_show(frame);
        // Busy until the next frame can be drawn, as a game's logic fills its time, never waiting idle: an emulator
        // skips idle time quickly, so the console's processor is kept working all the while
        while (!(frame = display_try_get())) {
            for (int i = 0; i < 64; i++) {
                spare = spare * 1.0001f + sinf(spare);
            }
        }
    }
}
