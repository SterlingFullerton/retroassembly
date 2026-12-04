// RetroAssembly's N64 stress test: a steady, heavy load for measuring how well a device runs N64 games. Each frame
// draws a lit, rolling landscape of about 3,200 z-buffered, shaded triangles under a sky, works out every vertex
// (height, normal, light, colour and distance haze) on the CPU, and reads part of the last frame and its depth buffer
// back, as many games do for their effects. It does the same work every frame, forever, so any ten seconds of it say
// the same thing about the device
#include <libdragon.h>
#include <math.h>
#include "rdp.h"

#define WIDTH 320
#define HEIGHT 240
// Squares on a side of the landscape: two triangles each
#define GRID 40
// Where the landscape is, ahead of the camera, and how far it reaches
#define NEAR 0.25f
#define FAR 5.0f

static rdp_vertex_t ground[GRID + 1][GRID + 1];

// The sky's colour at the horizon, which distant land fades into
static const float haze[3] = {0.72f, 0.80f, 0.92f};

static float clampf(float value, float low, float high) {
    return value < low ? low : (value > high ? high : value);
}

static float height_at(float x, float z, float time) {
    return 0.22f * sinf(x * 2.1f + time * 0.6f) * cosf(z * 1.3f - time * 0.4f) +
           0.10f * sinf(x * 5.3f - z * 2.2f + time) + 0.05f * cosf(z * 6.1f + x * 1.7f);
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
        const float z = depth + time * 0.5f;
        for (int column = 0; column <= GRID; column++) {
            // A little off the middle, so no column of corners falls straight down the screen: the graphics chip's emulator
            // drops some triangles with an edge exactly upright or level (see rdp.c)
            const float x = (column * step - 0.5f + 0.0137f) * 2.6f * (depth * 0.55f + 0.4f);
            // Low and level close to the camera, so the land always runs off the bottom of the screen
            const float rise = clampf((depth - NEAR) / 0.9f, 0, 1);
            float height = height_at(x, z, time) * rise - 0.12f * (1 - rise);
            const float water = -0.08f;
            // Water ripples a little, as water does
            const float surface = height < water ? water + 0.008f * sinf(x * 9.0f + time * 2.0f) * cosf(z * 7.0f) : height;
            // The normal, from the slope either side, then lit by the sun with some light from the sky
            const float e = 0.05f;
            const float dx = height_at(x + e, z, time) - height_at(x - e, z, time);
            const float dz = height_at(x, z + e, time) - height_at(x, z - e, time);
            float nx = -dx, ny = 2 * e, nz = -dz;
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
            vertex->z = 0.1f + 0.8f * clampf((depth - NEAR) / (FAR - NEAR), 0, 1);
            vertex->r = clampf(colour[0] * lit * (1 - mist) + haze[0] * mist, 0, 1);
            vertex->g = clampf(colour[1] * lit * (1 - mist) + haze[1] * mist, 0, 1);
            vertex->b = clampf(colour[2] * lit * (1 - mist) + haze[2] * mist, 0, 1);
            vertex->a = 1.0f;
        }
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
    static uint16_t depth[WIDTH * HEIGHT] __attribute__((aligned(64)));

    float time = 0.0f;
    uint32_t seen = 0;
    while (true) {
        surface_t *frame = display_get();
        rdp_begin();
        rdp_target(frame->buffer, depth, WIDTH, HEIGHT);
        // The colour read back from the last frame decides this one's clear colour, so the reading is used, not left out
        rdp_clear((uint16_t)(((4 + (seen & 1)) << 11) | (8 << 6) | (16 << 1) | 1));
        sky();
        rdp_mode_shaded_depth();
        place(time);
        for (int row = 0; row < GRID; row++) {
            for (int column = 0; column < GRID; column++) {
                rdp_triangle(&ground[row][column], &ground[row][column + 1], &ground[row + 1][column]);
                rdp_triangle(&ground[row + 1][column], &ground[row][column + 1], &ground[row + 1][column + 1]);
            }
        }
        rdp_run();

        // Reading the picture and the depth buffer back, which has an emulator copy them out of the graphics chip
        uint16_t *pixels = frame->buffer;
        data_cache_hit_invalidate(pixels, WIDTH * HEIGHT * 2);
        data_cache_hit_invalidate(depth, WIDTH * HEIGHT * 2);
        seen = 0;
        for (int y = 0; y < HEIGHT; y += 8) {
            for (int x = 0; x < WIDTH; x += 8) {
                seen += pixels[y * WIDTH + x] ^ depth[y * WIDTH + x];
            }
        }

        graphics_draw_text(frame, 16, 12, "RETROASSEMBLY N64 STRESS TEST");
        display_show(frame);
        time += 1.0f / 60.0f;
    }
}
