// Drawing on the N64's RDP straight from the CPU: a list of RDP commands built in memory and handed to the RDP, with
// no RSP microcode between. Emulators run games' graphics through their own stand-in for the RSP microcode games
// shipped with (HLE), which runs no other; drawn this way, a program needs no microcode, and runs with the emulator set
// as it is for games
#pragma once
#include <stdint.h>

typedef struct {
    float x, y, z;       // Screen position, in pixels; depth from 0 (near) to 1 (far)
    float r, g, b, a;    // Colour, each from 0 to 1
    float s, t;          // Where on the texture, in its texels, when one is drawn with
} rdp_vertex_t;

/** Starts a new list of commands */
void rdp_begin(void);
/** Draws on the 16-bit picture at `color` with depth buffer `depth`, both `width` by `height` */
void rdp_target(void *color, void *depth, int width, int height);
/** Fills the picture with `color` (RGBA 5551), and the depth buffer with the farthest depth */
void rdp_clear(uint16_t color);
/** Fills the rectangle from (x0, y0) to (x1, y1), inclusive, with `color` (RGBA 5551), ignoring depth */
void rdp_fill(int x0, int y0, int x1, int y1, uint16_t color);
/** Sets the RDP to draw shaded triangles, compared with and written to the depth buffer */
void rdp_mode_shaded_depth(void);
/**
 * Sets the RDP to draw triangles with `texels` (32 by 32, RGBA 5551) times their shade, compared with and written to
 * the depth buffer: loaded into the RDP's texture memory, repeated across, and smoothed between texels or not
 */
void rdp_mode_textured_depth(const uint16_t *texels, int smooth);
/**
 * Sets the RDP to draw rectangles with `texels` (32 by 32, RGBA 5551) as they are, over whatever is there, smoothed
 * between texels or not
 */
void rdp_mode_textured_flat(const uint16_t *texels, int smooth);
/** Adds a rectangle from (x0, y0) to (x1, y1), in pixels, with the whole texture across it */
void rdp_texture_rectangle(float x0, float y0, float x1, float y1);
/** Adds a depth-buffered triangle, shaded, and textured after rdp_mode_textured_depth */
void rdp_triangle(const rdp_vertex_t *v1, const rdp_vertex_t *v2, const rdp_vertex_t *v3);
/** Hands the list to the RDP and waits for it to finish drawing */
void rdp_run(void);
