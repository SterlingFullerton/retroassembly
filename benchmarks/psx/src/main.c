// RetroAssembly's PS1 stress test: a steady, heavy load for measuring how well a device runs PS1 games, in calm, soft
// colours and slow motion. Each frame it works out a gently rippling, lit landscape, a translucent lake over it, a ring
// of slowly turning cubes and a swirl of faint glowing sparks, every vertex put through the GTE as a game's would be, and sorts some nine hundred textured, shaded polygons
// into an ordering table for the GPU. While it waits for the GPU and the next frame it keeps the CPU and GTE working,
// never idle. All 24 SPU voices play a steady chord. It runs the same every frame, forever, so any ten seconds of it
// say the same thing about the device. Initialisation follows PSn00bSDK's own examples (graphics/gte, sound/vagsample)
#include <stdint.h>
#include <psxgpu.h>
#include <psxgte.h>
#include <psxspu.h>
#include <psxapi.h>
#include <psxetc.h>
#include <inline_c.h>
#include <hwregs_c.h>

#define SCREEN_XRES 320
#define SCREEN_YRES 240
#define CENTERX (SCREEN_XRES / 2)
#define CENTERY (SCREEN_YRES / 2)

#define OT_LEN 1024
#define PACKET_LEN 65536

// The landscape: GRID_X by GRID_Z squares, each a textured, Gouraud-shaded quad
#define GRID_X 28
#define GRID_Z 18
#define GRID_STEP 100
#define GRID_VERTS ((GRID_X + 1) * (GRID_Z + 1))
// The lake: a translucent sheet over the middle of the landscape
#define LAKE_X 16
#define LAKE_Z 10
#define LAKE_STEP 100
#define LAKE_VERTS ((LAKE_X + 1) * (LAKE_Z + 1))
// Cubes circling over the landscape, and glowing sparks rising around its middle
#define CUBES 48
#define CUBE_RADIUS 700
#define SPARKS 96

// Where the texture and its palette go in VRAM, beside the two 320x240 framebuffers
#define TEX_X 640
#define TEX_Y 0
#define CLUT_X 640
#define CLUT_Y 256

// Each buffer is drawn into its own half of VRAM and then shown from there
typedef struct {
	DISPENV disp;
	uint32_t ot[OT_LEN];
	uint8_t packets[PACKET_LEN];
} Buffer;

static Buffer buffers[2];
static int active;
static uint8_t *next_packet;

enum { CLUT_GRASS, CLUT_MOSS, CLUT_STONE, CLUT_WATER, CLUT_GLOW, CLUTS };
static uint16_t tpage_opaque, tpage_blend, tpage_add, cluts[CLUTS];
static MATRIX camera;

// Vertices are worked out in threes (GTE RTPT), so the arrays are rounded up. The GTE reads and writes them a word at
// a time (LWC2/SWC2), which faults on anything not word-aligned, so every array it touches is aligned to 4 bytes:
// DVECTOR and CVECTOR alone are only 2- and 1-byte aligned
#define ROUND3(n) (((n) + 2) / 3 * 3)
#define WORD_ALIGNED __attribute__((aligned(4)))
// The GTE macros don't tell the compiler they read memory, so stores the GTE is about to load are fenced in first
#define MEMORY_BARRIER() __asm__ volatile("" ::: "memory")
static SVECTOR grid_world[ROUND3(GRID_VERTS)] WORD_ALIGNED;
static DVECTOR grid_screen[ROUND3(GRID_VERTS)] WORD_ALIGNED;
static int32_t grid_depth[ROUND3(GRID_VERTS)];
static CVECTOR grid_colour[ROUND3(GRID_VERTS)] WORD_ALIGNED;
static SVECTOR lake_world[ROUND3(LAKE_VERTS)] WORD_ALIGNED;
static DVECTOR lake_screen[ROUND3(LAKE_VERTS)] WORD_ALIGNED;
static int32_t lake_depth[ROUND3(LAKE_VERTS)];
static SVECTOR spark_world[ROUND3(SPARKS)] WORD_ALIGNED;
static DVECTOR spark_screen[ROUND3(SPARKS)] WORD_ALIGNED;
static int32_t spark_depth[ROUND3(SPARKS)];

static SVECTOR cube_verts[8] WORD_ALIGNED = {
	{-40, -40, -40, 0}, {40, -40, -40, 0}, {-40, 40, -40, 0}, {40, 40, -40, 0},
	{40, -40, 40, 0}, {-40, -40, 40, 0}, {40, 40, 40, 0}, {-40, 40, 40, 0},
};
static SVECTOR cube_normals[6] WORD_ALIGNED = {
	{0, 0, -ONE, 0}, {0, 0, ONE, 0}, {0, -ONE, 0, 0}, {0, ONE, 0, 0}, {-ONE, 0, 0, 0}, {ONE, 0, 0, 0},
};
static const uint8_t cube_faces[6][4] = {
	{0, 1, 2, 3}, {4, 5, 6, 7}, {5, 4, 0, 1}, {6, 7, 3, 2}, {0, 2, 5, 7}, {3, 1, 6, 4},
};

// One white light from above and to the side, and a dim ambient: lit faces come out near 128, a texture's own colour
static MATRIX light_direction = {{{-2048, -2896, -1024}, {0, 0, 0}, {0, 0, 0}}, {0, 0, 0}};
static MATRIX light_colour = {{{ONE * 3 / 8, 0, 0}, {ONE * 3 / 8, 0, 0}, {ONE * 3 / 8, 0, 0}}, {0, 0, 0}};

static int clamp_ot(int z) {
	if (z < 1)
		return 1;
	if (z >= OT_LEN - 1)
		return OT_LEN - 2;
	return z;
}

// Busy work for the CPU and GTE while the GPU finishes or the next frame comes: a game would be running its logic.
// Results go to a volatile, so none of it is left out
static volatile int32_t filler_sink;
static void filler(void) {
	static SVECTOR v[3] WORD_ALIGNED = {{100, 200, 300, 0}, {-300, 100, 200, 0}, {200, -100, 400, 0}};
	int32_t z0, z1, z2, sum = 0;
	for (int i = 0; i < 16; i++) {
		gte_ldv3(&v[0], &v[1], &v[2]);
		gte_rtpt();
		gte_stsz3(&z0, &z1, &z2);
		sum += z0 ^ z1 ^ z2;
		v[i % 3].vx = (int16_t)((v[i % 3].vx * 5 + 7) & 511);
	}
	filler_sink += sum;
}

// One 16-colour palette: a ramp from a dark colour to a light one, each as 5-bit red, green and blue. Every entry has
// the semi-transparency bit set, so translucent polygons blend all of it (and none is the transparent 0x0000)
static void make_ramp(uint16_t *palette, int r0, int g0, int b0, int r1, int g1, int b1) {
	for (int i = 0; i < 16; i++) {
		int r = r0 + (r1 - r0) * i / 15, g = g0 + (g1 - g0) * i / 15, b = b0 + (b1 - b0) * i / 15;
		palette[i] = (uint16_t)(0x8000 | (b << 10) | (g << 5) | r);
	}
}

static void init_texture(void) {
	// A 64x64, 16-colour texture made here rather than loaded. At (0, 0) a 32x32 tile with a bevelled edge, its index
	// the distance in from the edge; at (32, 0) a 16x16 round glow, its index brightness. Each kind of thing has its
	// own palette, so the same texels make grass, stone and water
	static uint16_t pixels[64 * 16] WORD_ALIGNED;
	static uint16_t palettes[CLUTS][16] WORD_ALIGNED;
	for (int y = 0; y < 64; y++) {
		for (int x = 0; x < 64; x += 4) {
			uint16_t word = 0;
			for (int k = 0; k < 4; k++) {
				int px = x + k, index = 0;
				if (px < 32 && y < 32) {
					int tx = px < 16 ? px : 31 - px, ty = y < 16 ? y : 31 - y;
					int d = tx < ty ? tx : ty;
					index = d == 0 ? 2 : (7 + d > 15 ? 15 : 7 + d);
				} else if (px >= 32 && px < 48 && y < 16) {
					int dx = 2 * (px - 32) - 15, dy = 2 * y - 15;
					int glow = 15 - (dx * dx + dy * dy) / 15;
					index = glow < 0 ? 0 : glow;
				}
				word |= (uint16_t)(index << (k * 4));
			}
			pixels[y * 16 + x / 4] = word;
		}
	}
	// Soft, close ramps, so the grass and moss squares, the bevels and the sparks stay calm to look at
	make_ramp(palettes[CLUT_GRASS], 9, 12, 10, 13, 16, 12);
	make_ramp(palettes[CLUT_MOSS], 9, 12, 10, 13, 16, 13);
	make_ramp(palettes[CLUT_STONE], 13, 12, 13, 18, 17, 18);
	make_ramp(palettes[CLUT_WATER], 10, 12, 16, 13, 15, 19);
	make_ramp(palettes[CLUT_GLOW], 0, 0, 0, 9, 8, 7);

	RECT tex_rect = {TEX_X, TEX_Y, 16, 64};
	LoadImage(&tex_rect, (uint32_t *)pixels);
	DrawSync(0);
	for (int i = 0; i < CLUTS; i++) {
		RECT clut_rect = {CLUT_X, CLUT_Y + i, 16, 1};
		LoadImage(&clut_rect, (uint32_t *)palettes[i]);
		DrawSync(0);
		cluts[i] = getClut(CLUT_X, CLUT_Y + i);
	}
	tpage_opaque = getTPage(0, 0, TEX_X, TEX_Y);
	tpage_blend = getTPage(0, 0, TEX_X, TEX_Y);
	tpage_add = getTPage(0, 1, TEX_X, TEX_Y);
}

// One looping cycle of a sine wave, in four SPU ADPCM blocks of 28 samples, made here rather than loaded
#define SPU_SAMPLE_ADDR 0x1010
static uint32_t spu_wave[16];
static void init_sound(void) {
	static const int8_t sine[28] = {0, 2, 3, 4, 5, 6, 7, 7, 7, 6, 5, 4, 3, 2, 0, -2, -3, -4, -5, -6, -7, -7, -7, -6, -5, -4, -3, -2};
	uint8_t *bytes = (uint8_t *)spu_wave;
	for (int block = 0; block < 4; block++) {
		uint8_t *b = bytes + block * 16;
		b[0] = 3; // Filter 0, shift 3: each sample is its nibble times 512
		b[1] = block == 0 ? 4 : block == 3 ? 3 : 0; // Loop start on the first block, loop back after the last
		for (int i = 0; i < 14; i++)
			b[2 + i] = (uint8_t)((sine[i * 2] & 15) | ((sine[i * 2 + 1] & 15) << 4));
	}

	SpuInit();
	SpuSetTransferMode(SPU_TRANSFER_BY_DMA);
	SpuSetTransferStartAddr(SPU_SAMPLE_ADDR);
	SpuWrite(spu_wave, sizeof(spu_wave));
	SpuIsTransferCompleted(SPU_TRANSFER_WAIT);

	// A chord across four octaves, one note per voice: the wave is 28 samples long, so a note of f Hz plays it at
	// 28 * f samples a second
	static const uint16_t notes[8] = {131, 165, 196, 247, 262, 330, 392, 494};
	for (int ch = 0; ch < 24; ch++) {
		int hz = notes[ch & 7] >> (2 - ch / 8);
		SpuSetKey(0, 1 << ch);
		SPU_CH_FREQ(ch) = getSPUSampleRate(hz * 28);
		SPU_CH_ADDR(ch) = getSPUAddr(SPU_SAMPLE_ADDR);
		SPU_CH_VOL_L(ch) = 0x0300;
		SPU_CH_VOL_R(ch) = 0x0300;
		SPU_CH_ADSR1(ch) = 0x00ff;
		SPU_CH_ADSR2(ch) = 0x0000;
	}
	SpuSetKey(1, 0xffffff);
}

static void init(void) {
	ResetGraph(0);
	SetVideoMode(MODE_NTSC);

	SetDefDispEnv(&buffers[0].disp, 0, 0, SCREEN_XRES, SCREEN_YRES);
	SetDefDispEnv(&buffers[1].disp, SCREEN_XRES, 0, SCREEN_XRES, SCREEN_YRES);
	ClearOTagR(buffers[0].ot, OT_LEN);
	ClearOTagR(buffers[1].ot, OT_LEN);
	active = 0;
	next_packet = buffers[0].packets;

	InitGeom();
	gte_SetGeomOffset(CENTERX, CENTERY);
	gte_SetGeomScreen(CENTERX);
	gte_SetBackColor(56, 56, 64);
	gte_SetColorMatrix(&light_colour);

	FntLoad(960, 0);
	init_texture();
	init_sound();

	// The camera: tilted 40 degrees down at the landscape, from above and behind it
	int c = icos(455), s = isin(455);
	camera.m[0][0] = ONE; camera.m[0][1] = 0; camera.m[0][2] = 0;
	camera.m[1][0] = 0; camera.m[1][1] = (int16_t)c; camera.m[1][2] = (int16_t)-s;
	camera.m[2][0] = 0; camera.m[2][1] = (int16_t)s; camera.m[2][2] = (int16_t)c;
	camera.t[0] = 0; camera.t[1] = 60; camera.t[2] = 1450;

	for (int z = 0; z <= GRID_Z; z++)
		for (int x = 0; x <= GRID_X; x++) {
			SVECTOR *v = &grid_world[z * (GRID_X + 1) + x];
			v->vx = (int16_t)((x - GRID_X / 2) * GRID_STEP);
			v->vz = (int16_t)((z - 10) * GRID_STEP);
		}
	for (int z = 0; z <= LAKE_Z; z++)
		for (int x = 0; x <= LAKE_X; x++) {
			SVECTOR *v = &lake_world[z * (LAKE_X + 1) + x];
			v->vx = (int16_t)((x - LAKE_X / 2) * LAKE_STEP);
			v->vz = (int16_t)((z - LAKE_Z / 2 - 2) * LAKE_STEP);
		}
}

// Puts n vertices (a multiple of three) through the GTE with the current matrix
static void transform(const SVECTOR *world, DVECTOR *screen, int32_t *depth, int n) {
	MEMORY_BARRIER();
	for (int i = 0; i < n; i += 3) {
		gte_ldv3(&world[i], &world[i + 1], &world[i + 2]);
		gte_rtpt();
		gte_stsxy3(&screen[i], &screen[i + 1], &screen[i + 2]);
		gte_stsz3(&depth[i], &depth[i + 1], &depth[i + 2]);
	}
}

static void draw_landscape(uint32_t *ot, int time) {
	// Heights ripple with time; normals follow the slope; the GTE projects and lights every vertex
	for (int z = 0; z <= GRID_Z; z++)
		for (int x = 0; x <= GRID_X; x++) {
			int h = (isin(x * 300 + time * 12) * 70 >> 12) + (icos(z * 380 - time * 9) * 50 >> 12);
			grid_world[z * (GRID_X + 1) + x].vy = (int16_t)h;
		}
	gte_SetRotMatrix(&camera);
	gte_SetTransMatrix(&camera);
	gte_SetLightMatrix(&light_direction);
	transform(grid_world, grid_screen, grid_depth, ROUND3(GRID_VERTS));

	// Light each vertex as its normal is worked out. The GTE work sits in this loop, among ordinary loads and
	// stores, on purpose: pcsx_rearmed's dynarec stalled for seconds at a time on a separate tight loop of nothing but
	// GTE loads, lighting commands and GTE stores, and the screen stayed black
	static SVECTOR normal WORD_ALIGNED;
	for (int z = 0; z <= GRID_Z; z++)
		for (int x = 0; x <= GRID_X; x++) {
			int left = x > 0 ? x - 1 : x, right = x < GRID_X ? x + 1 : x;
			int back = z > 0 ? z - 1 : z, front = z < GRID_Z ? z + 1 : z;
			int i = z * (GRID_X + 1) + x;
			normal.vx = (int16_t)((grid_world[z * (GRID_X + 1) + right].vy - grid_world[z * (GRID_X + 1) + left].vy) * 20);
			normal.vy = -ONE;
			normal.vz = (int16_t)((grid_world[front * (GRID_X + 1) + x].vy - grid_world[back * (GRID_X + 1) + x].vy) * 20);
			MEMORY_BARRIER();
			gte_ldv0(&normal);
			gte_ncs();
			gte_strgb(&grid_colour[i]);
		}

	POLY_GT4 *p = (POLY_GT4 *)next_packet;
	for (int z = 0; z < GRID_Z; z++)
		for (int x = 0; x < GRID_X; x++) {
			int a = z * (GRID_X + 1) + x, b = a + 1, c = a + GRID_X + 1, d = c + 1;
			setPolyGT4(p);
			p->x0 = grid_screen[c].vx; p->y0 = grid_screen[c].vy;
			p->x1 = grid_screen[d].vx; p->y1 = grid_screen[d].vy;
			p->x2 = grid_screen[a].vx; p->y2 = grid_screen[a].vy;
			p->x3 = grid_screen[b].vx; p->y3 = grid_screen[b].vy;
			setRGB0(p, grid_colour[c].r, grid_colour[c].g, grid_colour[c].b);
			setRGB1(p, grid_colour[d].r, grid_colour[d].g, grid_colour[d].b);
			setRGB2(p, grid_colour[a].r, grid_colour[a].g, grid_colour[a].b);
			setRGB3(p, grid_colour[b].r, grid_colour[b].g, grid_colour[b].b);
			setUVWH(p, 0, 0, 31, 31);
			p->tpage = tpage_opaque;
			p->clut = cluts[(x + z) & 1 ? CLUT_MOSS : CLUT_GRASS];
			int otz = (grid_depth[a] + grid_depth[b] + grid_depth[c] + grid_depth[d]) >> 4;
			addPrim(ot + clamp_ot(otz), p);
			p++;
		}
	next_packet = (uint8_t *)p;
}

static void draw_lake(uint32_t *ot, int time) {
	for (int z = 0; z <= LAKE_Z; z++)
		for (int x = 0; x <= LAKE_X; x++)
			lake_world[z * (LAKE_X + 1) + x].vy = (int16_t)(isin(x * 500 + z * 300 + time * 20) * 8 >> 12);
	transform(lake_world, lake_screen, lake_depth, ROUND3(LAKE_VERTS));

	POLY_GT4 *p = (POLY_GT4 *)next_packet;
	for (int z = 0; z < LAKE_Z; z++)
		for (int x = 0; x < LAKE_X; x++) {
			int a = z * (LAKE_X + 1) + x, b = a + 1, c = a + LAKE_X + 1, d = c + 1;
			setPolyGT4(p);
			setSemiTrans(p, 1);
			p->x0 = lake_screen[c].vx; p->y0 = lake_screen[c].vy;
			p->x1 = lake_screen[d].vx; p->y1 = lake_screen[d].vy;
			p->x2 = lake_screen[a].vx; p->y2 = lake_screen[a].vy;
			p->x3 = lake_screen[b].vx; p->y3 = lake_screen[b].vy;
			// Brighter on the crests of the ripples
			int lc = 112 - lake_world[c].vy * 3, ld = 112 - lake_world[d].vy * 3;
			int la = 112 - lake_world[a].vy * 3, lb = 112 - lake_world[b].vy * 3;
			setRGB0(p, lc, lc, lc);
			setRGB1(p, ld, ld, ld);
			setRGB2(p, la, la, la);
			setRGB3(p, lb, lb, lb);
			setUVWH(p, 0, 0, 31, 31);
			p->tpage = tpage_blend;
			p->clut = cluts[CLUT_WATER];
			int otz = ((lake_depth[a] + lake_depth[b] + lake_depth[c] + lake_depth[d]) >> 4) - 2;
			addPrim(ot + clamp_ot(otz), p);
			p++;
		}
	next_packet = (uint8_t *)p;
}

static void draw_cubes(uint32_t *ot, int time) {
	POLY_FT4 *p = (POLY_FT4 *)next_packet;
	for (int k = 0; k < CUBES; k++) {
		int angle = k * (4096 / CUBES) + time * 4;
		static SVECTOR rotation WORD_ALIGNED;
		rotation = (SVECTOR){(int16_t)(time * 6 + k * 85), (int16_t)(time * 4 + k * 40), (int16_t)(k * 64), 0};
		MATRIX object, world, light;
		RotMatrix(&rotation, &object);
		object.t[0] = icos(angle) * CUBE_RADIUS >> 12;
		object.t[1] = -230 + (isin(angle * 3) * 40 >> 12);
		object.t[2] = isin(angle) * CUBE_RADIUS >> 12;
		CompMatrixLV(&camera, &object, &world);
		MulMatrix0(&light_direction, &object, &light);
		MEMORY_BARRIER();
		gte_SetRotMatrix(&world);
		gte_SetTransMatrix(&world);
		gte_SetLightMatrix(&light);

		for (int f = 0; f < 6; f++) {
			const uint8_t *face = cube_faces[f];
			int z;
			gte_ldv3(&cube_verts[face[0]], &cube_verts[face[1]], &cube_verts[face[2]]);
			gte_rtpt();
			gte_nclip();
			gte_stopz(&z);
			if (z < 0)
				continue;
			gte_avsz3();
			gte_stotz(&z);
			setPolyFT4(p);
			MEMORY_BARRIER();
			gte_stsxy0(&p->x0);
			gte_stsxy1(&p->x1);
			gte_stsxy2(&p->x2);
			gte_ldv0(&cube_verts[face[3]]);
			gte_rtps();
			gte_stsxy(&p->x3);
			gte_ldrgb(&p->r0);
			gte_ldv0(&cube_normals[f]);
			gte_ncs();
			gte_strgb(&p->r0);
			setUVWH(p, 0, 0, 31, 31);
			p->tpage = tpage_opaque;
			p->clut = cluts[CLUT_STONE];
			addPrim(ot + clamp_ot(z), p);
			p++;
		}
	}
	next_packet = (uint8_t *)p;
}

static void draw_sparks(uint32_t *ot, int time) {
	for (int k = 0; k < SPARKS; k++) {
		int angle = k * 213 + time * 6;
		int radius = 250 + (k & 7) * 40;
		SVECTOR *v = &spark_world[k];
		v->vx = (int16_t)(icos(angle) * radius >> 12);
		v->vy = (int16_t)(-((k * 37 + time * 2) % 600));
		v->vz = (int16_t)(isin(angle) * radius >> 12);
	}
	gte_SetRotMatrix(&camera);
	gte_SetTransMatrix(&camera);
	transform(spark_world, spark_screen, spark_depth, ROUND3(SPARKS));

	POLY_FT4 *p = (POLY_FT4 *)next_packet;
	for (int k = 0; k < SPARKS; k++) {
		int depth = spark_depth[k];
		if (depth < 64)
			continue;
		int half = 4000 / depth + 1;
		int x = spark_screen[k].vx, y = spark_screen[k].vy;
		setPolyFT4(p);
		setSemiTrans(p, 1);
		setXY4(p, x - half, y - half, x + half, y - half, x - half, y + half, x + half, y + half);
		// Each spark fades in as it rises from the lake and out before it wraps back down, over about a second
		// each way, so none pops in or out
		int rise = -spark_world[k].vy, glow = 128;
		if (rise < 150)
			glow = rise * 128 / 150;
		else if (rise > 400)
			glow = (600 - rise) * 128 / 200;
		setRGB0(p, glow, glow, glow);
		setUVWH(p, 32, 0, 15, 15);
		p->tpage = tpage_add;
		p->clut = cluts[CLUT_GLOW];
		addPrim(ot + clamp_ot((depth >> 2) - 4), p);
		p++;
	}
	next_packet = (uint8_t *)p;
}

// Puts the drawing setup for the buffer at the back of its ordering table, so the GPU takes it first: the area and
// offset to draw at, dithering on, and the sky
static void sort_environment(uint32_t *ot, int x) {
	FILL *sky = (FILL *)next_packet;
	setFill(sky);
	setXY0(sky, x, 0);
	setWH(sky, SCREEN_XRES, SCREEN_YRES);
	setRGB0(sky, 72, 80, 102);
	addPrim(ot + OT_LEN - 1, sky);
	DR_TPAGE *mode = (DR_TPAGE *)(sky + 1);
	setDrawTPage(mode, 0, 1, tpage_opaque);
	addPrim(ot + OT_LEN - 1, mode);
	DR_OFFSET *offset = (DR_OFFSET *)(mode + 1);
	setDrawOffset(offset, x, 0);
	addPrim(ot + OT_LEN - 1, offset);
	DR_AREA *area = (DR_AREA *)(offset + 1);
	setDrawAreaXY(area, x, 0, x + SCREEN_XRES - 1, SCREEN_YRES - 1);
	addPrim(ot + OT_LEN - 1, area);
	next_packet = (uint8_t *)(area + 1);
}

// Sends the finished frame to the GPU and shows the one before. The frame, its drawing setup included, goes as one
// DMA linked list, started and waited for on the DMA and GPU registers directly, so the wait is a loop of useful work
// rather than PSn00bSDK's DrawSync(), and nothing hangs on the DMA-done interrupt. The CPU keeps working until the
// next vertical blank too
static void display(void) {
	uint32_t *ot = buffers[active].ot;
	sort_environment(ot, active * SCREEN_XRES);

	while ((DMA_CHCR(DMA_GPU) & (1 << 24)) || !(GPU_GP1 & (1 << 26)))
		filler();
	static int last_vblank;
	while (VSync(-1) == last_vblank)
		filler();
	last_vblank = VSync(-1);

	// The last frame is finished: show it, and start drawing this one into the other half
	PutDispEnv(&buffers[active ^ 1].disp);
	SetDispMask(1);
	GPU_GP1 = 0x04000002; // DMA to GP0
	DMA_MADR(DMA_GPU) = (uint32_t)(ot + OT_LEN - 1);
	DMA_BCR(DMA_GPU) = 0;
	DMA_CHCR(DMA_GPU) = 0x01000401; // Linked list, from RAM

	active ^= 1;
	next_packet = buffers[active].packets;
	ClearOTagR(buffers[active].ot, OT_LEN);
}

int main(int argc, const char **argv) {
	init();
	int time = 0;
	while (1) {
		uint32_t *ot = buffers[active].ot;
		draw_landscape(ot, time);
		draw_lake(ot, time);
		draw_cubes(ot, time);
		draw_sparks(ot, time);
		next_packet = (uint8_t *)FntSort(ot, next_packet, 44, 12, "RETROASSEMBLY PS1 STRESS TEST");
		display();
		time++;
	}
	return 0;
}
