// Drawing on the N64's RDP straight from the CPU: a list of RDP commands built in memory and handed to the RDP, with
// no RSP microcode between. Emulators run games' graphics through their own stand-in for the RSP microcode games
// shipped with (HLE), which runs no other; drawn this way, a program needs no microcode, and runs with the emulator set
// as it is for games
#pragma once
#include <stdint.h>

typedef struct {
    float x, y, z;       // Screen position, in pixels; depth from 0 (near) to 1 (far)
    float r, g, b, a;    // Colour, each from 0 to 1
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
/** Adds a shaded, depth-buffered triangle */
void rdp_triangle(const rdp_vertex_t *v1, const rdp_vertex_t *v2, const rdp_vertex_t *v3);
/** Hands the list to the RDP and waits for it to finish drawing */
void rdp_run(void);
