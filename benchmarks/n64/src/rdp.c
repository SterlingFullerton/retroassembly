// See rdp.h. The triangle's coefficients are worked out as libdragon's CPU triangle code works them out
// (src/rdpq/rdpq_tri.c, public domain), written into our own list rather than libdragon's RSP queue
#include "rdp.h"
#include <float.h>
#include <libdragon.h>
#include <math.h>

// Room for a frame's commands: a shaded, depth-buffered triangle takes 28 words
#define LIST_WORDS (128 * 1024)
static uint32_t list[LIST_WORDS] __attribute__((aligned(16)));
static volatile uint32_t *out;
static int used;
static void *color_image, *depth_image;
static int target_width, target_height;

#define RA_DP_START (*(volatile uint32_t *)0xA4100000)
#define RA_DP_END (*(volatile uint32_t *)0xA4100004)
#define RA_DP_STATUS (*(volatile uint32_t *)0xA410000C)
#define RA_DP_PIPE_BUSY (1 << 5)
#define RA_DP_CMD_BUSY (1 << 6)
#define RA_DP_START_VALID (1 << 10)
#define DP_CLEAR_XBUS 0x1

static void word(uint32_t value) {
    if (used < LIST_WORDS) {
        out[used++] = value;
    }
}

static void command(uint8_t id, uint32_t high, uint32_t low) {
    word(((uint32_t)id << 24) | (high & 0xFFFFFF));
    word(low);
}

static void sync_pipe(void) { command(0x27, 0, 0); }

static void other_modes(uint64_t modes) { command(0x2F, (uint32_t)(modes >> 32), (uint32_t)modes); }

void rdp_begin(void) {
    out = UncachedAddr(list);
    used = 0;
}

static void color_target(void *image) {
    command(0x3F, (0 << 21) | (2 << 19) | (target_width - 1), PhysicalAddr(image));
}

void rdp_target(void *color, void *depth, int width, int height) {
    color_image = color;
    depth_image = depth;
    target_width = width;
    target_height = height;
    sync_pipe();
    color_target(color);
    command(0x3E, 0, PhysicalAddr(depth));
    command(0x2D, 0, ((uint32_t)(width << 2) << 12) | (uint32_t)(height << 2));
}

static void fill(void *image, uint16_t value) {
    sync_pipe();
    color_target(image);
    other_modes(SOM_CYCLE_FILL);
    command(0x37, 0, ((uint32_t)value << 16) | value);
    command(0x36, ((uint32_t)((target_width - 1) << 2) << 12) | (uint32_t)((target_height - 1) << 2), 0);
}

void rdp_fill(int x0, int y0, int x1, int y1, uint16_t color) {
    sync_pipe();
    other_modes(SOM_CYCLE_FILL);
    command(0x37, 0, ((uint32_t)color << 16) | color);
    command(0x36, ((uint32_t)(x1 << 2) << 12) | (uint32_t)(y1 << 2), ((uint32_t)(x0 << 2) << 12) | (uint32_t)(y0 << 2));
}

void rdp_clear(uint16_t color) {
    fill(depth_image, 0xFFFC);
    fill(color_image, color);
}

void rdp_mode_shaded_depth(void) {
    sync_pipe();
    other_modes(SOM_CYCLE_1 | SOM_RGBDITHER_NONE | SOM_ALPHADITHER_NONE | SOM_ZMODE_OPAQUE | SOM_Z_COMPARE |
                SOM_Z_WRITE);
    uint64_t combine = RDPQ_COMBINER_SHADE & ~RDPQ_COMBINER_2PASS;
    command(0x3C, (uint32_t)(combine >> 32), (uint32_t)combine);
}

// floorf, quickly: the C library's is slow on the console's processor
static int32_t floor_int(float value) {
    int32_t whole = (int32_t)value;
    return value < (float)whole ? whole - 1 : whole;
}

static int32_t fixed16(float value) {
    if (value >= 32768.f) {
        return 0x7FFFFFFF;
    }
    if (value < -32768.f) {
        return (int32_t)0x80000000;
    }
    return floor_int(value * 65536.f);
}

static int32_t clamp(int32_t value, int32_t low, int32_t high) {
    return value < low ? low : (value > high ? high : value);
}

// GLideN64, the N64 graphics emulator the app uses, works triangles drawn this way back into corners to draw them, and
// drops some of those with an edge exactly upright or exactly level, leaving holes: the stress test keeps clear of them
//
// It also leaves hairline cracks between neighbouring triangles, as it works each one's corners out separately: each is
// grown by a third of a pixel from its middle, so neighbours overlap a little rather than meet, and the depth buffer
// decides the overlap
#define GROW 0.35f

static void grown(const rdp_vertex_t *vertex, float cx, float cy, rdp_vertex_t *out_vertex) {
    *out_vertex = *vertex;
    const float dx = vertex->x - cx, dy = vertex->y - cy;
    // The distance from the middle, near enough (within 8%) without a square root, which is slow on the console
    const float ax = fabsf(dx), ay = fabsf(dy);
    const float length = ax > ay ? ax + 0.4f * ay : ay + 0.4f * ax;
    if (length > 0.001f) {
        const float scale = GROW / length;
        out_vertex->x += dx * scale;
        out_vertex->y += dy * scale;
    }
}

void rdp_triangle(const rdp_vertex_t *a, const rdp_vertex_t *b, const rdp_vertex_t *c) {
    const float cx = (a->x + b->x + c->x) / 3, cy = (a->y + b->y + c->y) / 3;
    rdp_vertex_t ga, gb, gc;
    grown(a, cx, cy, &ga);
    grown(b, cx, cy, &gb);
    grown(c, cx, cy, &gc);
    const rdp_vertex_t *v1 = &ga, *v2 = &gb, *v3 = &gc;
    const rdp_vertex_t *swap;
    if (v1->y > v2->y) { swap = v1; v1 = v2; v2 = swap; }
    if (v2->y > v3->y) { swap = v2; v2 = v3; v3 = swap; }
    if (v1->y > v2->y) { swap = v1; v1 = v2; v2 = swap; }

    // Edges
    const int32_t y1q = floor_int(v1->y * 4), y2q = floor_int(v2->y * 4), y3q = floor_int(v3->y * 4);
    const float y1 = y1q * 0.25f, y2 = y2q * 0.25f, y3 = y3q * 0.25f;
    const int32_t y1f = clamp(y1q, -4096 * 4, 4095 * 4);
    const int32_t y2f = clamp(y2q, -4096 * 4, 4095 * 4);
    const int32_t y3f = clamp(y3q, -4096 * 4, 4095 * 4);
    const float hx = v3->x - v1->x, hy = y3 - y1, mx = v2->x - v1->x, my = y2 - y1;
    const float lx = v3->x - v2->x, ly = y3 - y2;
    const float nz = hx * my - hy * mx;
    const float factor = fabsf(nz) > FLT_MIN ? -1.0f / nz : 0;
    const uint32_t left = nz < 0;
    const float ish = fabsf(hy) > FLT_MIN ? hx / hy : 0;
    const float ism = fabsf(my) > FLT_MIN ? mx / my : 0;
    const float isl = fabsf(ly) > FLT_MIN ? lx / ly : 0;
    const float fy = (float)floor_int(y1) - y1;

    // Shaded and depth-buffered: 0x08 | 0x04 | 0x01
    word((0x0Du << 24) | (left << 23) | ((uint32_t)y3f & 0x3FFF));
    word((((uint32_t)y2f & 0x3FFF) << 16) | ((uint32_t)y1f & 0x3FFF));
    word((uint32_t)fixed16(v2->x));
    word((uint32_t)fixed16(isl));
    word((uint32_t)fixed16(v1->x + fy * ish));
    word((uint32_t)fixed16(ish));
    word((uint32_t)fixed16(v1->x + fy * ism));
    word((uint32_t)fixed16(ism));

    // Shade: red, green and blue across the triangle, alpha always whole
    const float c1[3] = {v1->r, v1->g, v1->b};
    const float c2[3] = {v2->r, v2->g, v2->b};
    const float c3[3] = {v3->r, v3->g, v3->b};
    int32_t start[4] = {0, 0, 0, 255 << 16}, ddx[4] = {0}, dde[4] = {0}, ddy[4] = {0};
    for (int i = 0; i < 3; i++) {
        const float m = (c2[i] - c1[i]) * 255.f, h = (c3[i] - c1[i]) * 255.f;
        const float dx = (hy * m - my * h) * factor, dy = (mx * h - hx * m) * factor;
        const float de = dy + dx * ish;
        start[i] = fixed16(c1[i] * 255.f + fy * de);
        ddx[i] = fixed16(dx);
        dde[i] = fixed16(de);
        ddy[i] = fixed16(dy);
    }
    word(((uint32_t)start[0] & 0xFFFF0000) | (0xFFFF & ((uint32_t)start[1] >> 16)));
    word(((uint32_t)start[2] & 0xFFFF0000) | (0xFFFF & ((uint32_t)start[3] >> 16)));
    word(((uint32_t)ddx[0] & 0xFFFF0000) | (0xFFFF & ((uint32_t)ddx[1] >> 16)));
    word(((uint32_t)ddx[2] & 0xFFFF0000) | (0xFFFF & ((uint32_t)ddx[3] >> 16)));
    word(((uint32_t)start[0] << 16) | ((uint32_t)start[1] & 0xFFFF));
    word(((uint32_t)start[2] << 16) | ((uint32_t)start[3] & 0xFFFF));
    word(((uint32_t)ddx[0] << 16) | ((uint32_t)ddx[1] & 0xFFFF));
    word(((uint32_t)ddx[2] << 16) | ((uint32_t)ddx[3] & 0xFFFF));
    word(((uint32_t)dde[0] & 0xFFFF0000) | (0xFFFF & ((uint32_t)dde[1] >> 16)));
    word(((uint32_t)dde[2] & 0xFFFF0000) | (0xFFFF & ((uint32_t)dde[3] >> 16)));
    word(((uint32_t)ddy[0] & 0xFFFF0000) | (0xFFFF & ((uint32_t)ddy[1] >> 16)));
    word(((uint32_t)ddy[2] & 0xFFFF0000) | (0xFFFF & ((uint32_t)ddy[3] >> 16)));
    word(((uint32_t)dde[0] << 16) | ((uint32_t)dde[1] & 0xFFFF));
    word(((uint32_t)dde[2] << 16) | ((uint32_t)dde[3] & 0xFFFF));
    word(((uint32_t)ddy[0] << 16) | ((uint32_t)ddy[1] & 0xFFFF));
    word(((uint32_t)ddy[2] << 16) | ((uint32_t)ddy[3] & 0xFFFF));

    // Depth
    const float z1 = v1->z * 0x7FFF, mz = v2->z * 0x7FFF - z1, hz = v3->z * 0x7FFF - z1;
    const float dzdx = (hy * mz - my * hz) * factor, dzdy = (mx * hz - hx * mz) * factor;
    const float dzde = dzdy + dzdx * ish;
    word((uint32_t)fixed16(z1 + fy * dzde));
    word((uint32_t)fixed16(dzdx));
    word((uint32_t)fixed16(dzde));
    word((uint32_t)fixed16(dzdy));
}

void rdp_run(void) {
    // Sync full: done drawing everything, before the CPU reads the picture
    command(0x29, 0, 0);
    while (RA_DP_STATUS & RA_DP_START_VALID) {}
    RA_DP_STATUS = DP_CLEAR_XBUS;
    RA_DP_START = PhysicalAddr(list);
    RA_DP_END = PhysicalAddr(list) + used * 4;
    while (RA_DP_STATUS & (RA_DP_PIPE_BUSY | RA_DP_CMD_BUSY)) {}
}
