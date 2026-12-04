// RetroAssembly's DS stress test: a steady, heavy load for measuring how well a device runs DS games, in calm, soft
// colours and slow motion. The main screen draws a gently rippling, softly textured landscape under four lights and 64
// slowly turning, see-through cubes over it, every vertex lit by the 3D engine, about 1,170 polygons a frame. The sub
// screen scrolls three tiled layers, a dusk sky, a floor of large squares and clouds, changes two of them and the
// sky's colour line by line from the HBlank interrupt, and turns 128 sprites through 32 rotation matrices. All 16 sound channels play. The ARM9 works out the landscape and its normals
// with the DS's divider and square root units, then keeps busy until the next frame rather than waiting idle. It runs
// the same every frame, forever
#include <nds.h>
#include <stdio.h>
#include "art.h"

// Squares on a side of the landscape
#define GRID 28
// Spinning cubes, CUBES_SIDE by CUBES_SIDE
#define CUBES_SIDE 8
#define SPRITES 128
#define MATRICES 32

static v16 heights[GRID + 1][GRID + 1];
static u32 normals[GRID + 1][GRID + 1];
static v16 places[GRID + 1];
static u16 textures[2][64 * 64];

static volatile int frame;

static u32 churned[1024];
static volatile u32 churnSink;

// Squares of a cube's faces: four corners each, and the face's normal
static const v16 cubeCorners[8][3] = {
    {floattov16(-0.1), floattov16(-0.1), floattov16(0.1)}, {floattov16(0.1), floattov16(-0.1), floattov16(0.1)},
    {floattov16(0.1), floattov16(-0.1), floattov16(-0.1)}, {floattov16(-0.1), floattov16(-0.1), floattov16(-0.1)},
    {floattov16(-0.1), floattov16(0.1), floattov16(0.1)},  {floattov16(0.1), floattov16(0.1), floattov16(0.1)},
    {floattov16(0.1), floattov16(0.1), floattov16(-0.1)},  {floattov16(-0.1), floattov16(0.1), floattov16(-0.1)},
};
static const u8 cubeFaces[6][4] = {{3, 2, 1, 0}, {0, 1, 5, 4}, {1, 2, 6, 5}, {2, 3, 7, 6}, {3, 0, 4, 7}, {5, 6, 7, 4}};
static const u32 cubeNormals[6] = {
    NORMAL_PACK(0, floattov10(-0.97), 0), NORMAL_PACK(0, 0, floattov10(0.97)),  NORMAL_PACK(floattov10(0.97), 0, 0),
    NORMAL_PACK(0, 0, floattov10(-0.97) & 0x3FF), NORMAL_PACK(floattov10(-0.97), 0, 0), NORMAL_PACK(0, floattov10(0.97), 0),
};
static const u32 cubeTexels[4] = {
    TEXTURE_PACK(inttot16(64), 0), TEXTURE_PACK(inttot16(64), inttot16(64)), TEXTURE_PACK(0, inttot16(64)), TEXTURE_PACK(0, 0),
};

static void makeTextures(void) {
    for (int y = 0; y < 64; y++) {
        for (int x = 0; x < 64; x++) {
            int check = ((x >> 3) ^ (y >> 3)) & 1;
            int ring = ((x - 32) * (x - 32) + (y - 32) * (y - 32)) >> 6;
            // Soft: large, gently shaded squares, the two shades close
            textures[0][y * 64 + x] = check ? RGB15(13 + (x >> 4), 16, 13 + (y >> 4)) : RGB15(12 + (x >> 4), 15, 13 + (y >> 4));
            int edge = x < 6 || x > 57 || y < 6 || y > 57;
            textures[1][y * 64 + x] = edge ? RGB15(22, 21, 24) : RGB15(16 + (ring >> 3), 17 + (ring >> 3), 22);
        }
    }
}

// Heights of the landscape this frame, and a normal at every corner, worked out on the ARM9 as a game works out its
// models' animation
static void shapeLandscape(int time) {
    for (int row = 0; row <= GRID; row++) {
        for (int column = 0; column <= GRID; column++) {
            int wave = (sinLerp(column * 1170 + time * 100) * cosLerp(row * 1400 - time * 75)) >> 12;
            int ripple = sinLerp((column + row) * 2600 - time * 160);
            heights[row][column] = (wave * 1300 + ripple * 250) >> 12;
        }
    }
    int step = places[1] - places[0];
    for (int row = 0; row <= GRID; row++) {
        for (int column = 0; column <= GRID; column++) {
            int left = heights[row][column > 0 ? column - 1 : column];
            int right = heights[row][column < GRID ? column + 1 : column];
            int back = heights[row > 0 ? row - 1 : row][column];
            int front = heights[row < GRID ? row + 1 : row][column];
            int x = left - right, y = 2 * step, z = back - front;
            int length = sqrt32(x * x + y * y + z * z);
            int nx = div32(x * 511, length), ny = div32(y * 511, length), nz = div32(z * 511, length);
            normals[row][column] = NORMAL_PACK(nx & 0x3FF, ny & 0x3FF, nz & 0x3FF);
        }
    }
}

static inline void corner(int row, int column) {
    glNormal(normals[row][column]);
    GFX_TEX_COORD = TEXTURE_PACK(inttot16(column * 16), inttot16(row * 16));
    glVertex3v16(places[column], heights[row][column], places[row]);
}

static void drawScene(int time, int textureIds[2]) {
    glMatrixMode(GL_MODELVIEW);
    glLoadIdentity();
    gluLookAtf32(0, floattof32(1.9), floattof32(3.0), 0, floattof32(-0.2), 0, 0, inttof32(1), 0);

    // Four soft, nearly white lights
    glLight(0, RGB15(22, 22, 22), 0, floattov10(-0.97), 0);
    glLight(1, RGB15(12, 10, 10), floattov10(-0.7), floattov10(-0.5), floattov10(0.5));
    glLight(2, RGB15(10, 12, 10), floattov10(0.7), floattov10(-0.5), floattov10(0.5));
    glLight(3, RGB15(10, 10, 12), 0, floattov10(-0.5), floattov10(-0.85));
    glMaterialf(GL_AMBIENT, RGB15(6, 6, 6));
    glMaterialf(GL_DIFFUSE, RGB15(20, 20, 20));
    glMaterialf(GL_SPECULAR, BIT(15) | RGB15(12, 12, 12));
    glMaterialf(GL_EMISSION, RGB15(2, 2, 2));
    glMaterialShinyness();

    // The landscape, opaque, every square drawn whichever way it faces
    glBindTexture(0, textureIds[0]);
    glPolyFmt(POLY_ALPHA(31) | POLY_ID(0) | POLY_CULL_NONE | POLY_FORMAT_LIGHT0 | POLY_FORMAT_LIGHT1 | POLY_FORMAT_LIGHT2 |
              POLY_FORMAT_LIGHT3);
    glBegin(GL_QUADS);
    for (int row = 0; row < GRID; row++) {
        for (int column = 0; column < GRID; column++) {
            corner(row, column);
            corner(row + 1, column);
            corner(row + 1, column + 1);
            corner(row, column + 1);
        }
    }

    // The cubes, see-through, so the 3D engine sorts and blends them. Each face has its own polygon ID: the DS doesn't
    // blend a see-through polygon over another with the same ID, so with one ID faces would pop in and out as the
    // cubes turn and the sorted order changes
    glBindTexture(0, textureIds[1]);
    for (int cube = 0; cube < CUBES_SIDE * CUBES_SIDE; cube++) {
        int across = cube % CUBES_SIDE, along = cube / CUBES_SIDE;
        glPushMatrix();
        glTranslatef32(floattof32(-1.6) + across * floattof32(0.45), floattof32(0.55) + (sinLerp(cube * 3000 + time * 130) >> 3),
                       floattof32(-1.6) + along * floattof32(0.45));
        glRotateXi(time * 50 + cube * 900);
        glRotateYi(time * 75 + cube * 500);
        for (int face = 0; face < 6; face++) {
            glPolyFmt(POLY_ALPHA(20) | POLY_ID(1 + (cube * 6 + face) % 62) | POLY_CULL_NONE | POLY_FORMAT_LIGHT0 |
                      POLY_FORMAT_LIGHT1 | POLY_FORMAT_LIGHT2 | POLY_FORMAT_LIGHT3);
            glBegin(GL_QUADS);
            glNormal(cubeNormals[face]);
            for (int i = 0; i < 4; i++) {
                const v16 *at = cubeCorners[cubeFaces[face][i]];
                GFX_TEX_COORD = cubeTexels[i];
                glVertex3v16(at[0], at[1], at[2]);
            }
        }
        glPopMatrix(1);
    }
    glFlush(0);
}

// Sub screen: three tiled layers under the title, 128 turning sprites
#define HORIZON 128
static int bgs[3];
static u16 *spriteGfx[4];
static int skyColour;
// Each line's sky colour and the floor's speed, for the HBlank interrupt
static u16 sky[264];
static s16 depth[264];

static void setUpSubScreen(void) {
    videoSetModeSub(MODE_0_2D);
    vramSetBankC(VRAM_C_SUB_BG);
    vramSetBankD(VRAM_D_SUB_SPRITE);

    static PrintConsole console;
    consoleInit(&console, 0, BgType_Text4bpp, BgSize_T_256x256, 0, 1, false, true);
    bgSetPriority(console.bgId, 0);
    iprintf("\x1b[1;2HRETROASSEMBLY DS STRESS TEST");
    fflush(stdout);
    u16 *textMap = bgGetMapPtr(console.bgId);
    artTitleBar(textMap, (u32 *)bgGetGfxPtr(console.bgId), BG_PALETTE_SUB, 1);
    int textPalette = textMap[32 + 2] >> 12;

    // The front layer's clouds, the floor, and the sky at the back, each with a palette the title doesn't use
    int palettes[3], next = 1;
    for (int layer = 0; layer < 3; layer++, next++) {
        if (next == textPalette) next++;
        palettes[layer] = next;
        bgs[layer] = bgInitSub(layer + 1, BgType_Text4bpp, BgSize_T_512x256, 2 + layer * 2, 2);
        bgSetPriority(bgs[layer], layer + 1);
    }
    artTiles((u32 *)bgGetGfxPtr(bgs[0]));
    artCloudMap(bgGetMapPtr(bgs[0]), palettes[0], 4, 12);
    artFloorMap(bgGetMapPtr(bgs[1]), palettes[1], HORIZON / 8);
    artSkyMap(bgGetMapPtr(bgs[2]), palettes[2]);
    artPalettes(BG_PALETTE_SUB, palettes[2], palettes[1], palettes[0]);
    skyColour = palettes[2] * 16 + 1;
    BG_PALETTE_SUB[0] = ART_RGB(9, 10, 14);

    oamInit(&oamSub, SpriteMapping_1D_128, false);
    for (int shape = 0; shape < 4; shape++) {
        spriteGfx[shape] = oamAllocateGfx(&oamSub, SpriteSize_32x32, SpriteColorFormat_16Color);
        artSprite(spriteGfx[shape], shape, 32);
    }
    artSpritePalettes(SPRITE_PALETTE_SUB);

    for (int line = 0; line < 264; line++) {
        sky[line] = artSkyColour(line, HORIZON);
        // Rows of squares 16 lines tall below the horizon, each nearer one sliding faster, at most a pixel a frame so
        // light and dark squares pass any point less than twice a second
        depth[line] = line >= HORIZON + 8 ? ((line - HORIZON - 8) >> 4) + 1 : 0;
    }
}

static void moveSprites(int time) {
    for (int matrix = 0; matrix < MATRICES; matrix++) {
        // Hardware scale is inverse: between 384 and 480 shows them at about half to two thirds of their size
        int scale = 432 + (sinLerp(matrix * 1024 + time * 100) * 48 >> 12);
        oamRotateScale(&oamSub, matrix, matrix * 1024 + time * 65, scale, scale);
    }
    // Centres below the title; a double-size sprite's 64 by 64 box is drawn from 32 up and left of its centre
    for (int sprite = 0; sprite < SPRITES; sprite++) {
        int x = 128 + ((sinLerp(sprite * 1311 + time * 60) * 112) >> 12) - 32;
        int y = 110 + ((cosLerp(sprite * 977 + time * 45) * 66) >> 12) - 32;
        oamSet(&oamSub, sprite, x, y, 1, sprite & 3, SpriteSize_32x32, SpriteColorFormat_16Color, spriteGfx[sprite & 3],
               sprite % MATRICES, true, false, false, false, false);
    }
}

// Each line of the sub screen, for the next line: the clouds' scroll is set again, the floor below the horizon moves faster
// row by row the nearer it is, as if in perspective, and the sky's colour steps along its gradient
static void onHBlank(void) {
    int line = REG_VCOUNT + 1;
    if (line >= 263) line = 0;
    REG_BG1HOFS_SUB = frame >> 1;
    REG_BG2HOFS_SUB = (frame * depth[line]) >> 3;
    BG_PALETTE_SUB[skyColour] = sky[line];
}

static void startSound(void) {
    // One cycle of three waves, looped by the sound channels
    static s8 sine[64] __attribute__((aligned(4)));
    static s8 saw[128] __attribute__((aligned(4)));
    static s16 square[32] __attribute__((aligned(4)));
    for (int i = 0; i < 64; i++) sine[i] = sinLerp(i * 512) >> 5;
    for (int i = 0; i < 128; i++) saw[i] = i * 2 - 128;
    for (int i = 0; i < 32; i++) square[i] = i < 16 ? 0x3000 : -0x3000;
    DC_FlushRange(sine, sizeof sine);
    DC_FlushRange(saw, sizeof saw);
    DC_FlushRange(square, sizeof square);

    soundEnable();
    // The six tone channels, then the two noise channels, then the eight sample channels the rest leave free
    static const u16 tones[6] = {220, 277, 330, 440, 554, 659};
    for (int i = 0; i < 6; i++) soundPlayPSG((DutyCycle)(i % 7), tones[i], 12, 20 + i * 17);
    soundPlayNoise(3000, 6, 40);
    soundPlayNoise(9000, 6, 88);
    for (int i = 0; i < 8; i++) {
        int pitch = 110 << (i & 3);
        if (i % 3 == 0) soundPlaySample(sine, SoundFormat_8Bit, sizeof sine, pitch * 64, 14, 16 * i, true, 0);
        else if (i % 3 == 1) soundPlaySample(saw, SoundFormat_8Bit, sizeof saw, pitch * 128 / 2, 8, 16 * i, true, 0);
        else soundPlaySample(square, SoundFormat_16Bit, sizeof square, pitch * 32, 8, 16 * i, true, 0);
    }
}

// Work for the ARM9 while it would otherwise wait for the next frame
static void churn(void) {
    u32 value = churned[0];
    for (int i = 0; i < 64; i++) {
        value = value * 1664525u + 1013904223u;
        churned[(value >> 22) & 1023] ^= value;
    }
    churned[0] = value;
    churnSink = value;
}

int main(void) {
    videoSetMode(MODE_0_3D);
    vramSetBankA(VRAM_A_TEXTURE);
    glInit();
    glEnable(GL_TEXTURE_2D | GL_ANTIALIAS | GL_BLEND);
    glViewport(0, 0, 255, 191);
    glClearColor(9, 10, 14, 31);
    glClearPolyID(63);
    glClearDepth(0x7FFF);

    makeTextures();
    DC_FlushRange(textures, sizeof textures);
    int textureIds[2];
    glGenTextures(2, textureIds);
    for (int i = 0; i < 2; i++) {
        glBindTexture(0, textureIds[i]);
        glTexImage2D(0, 0, GL_RGB, TEXTURE_SIZE_64, TEXTURE_SIZE_64, 0, TEXGEN_TEXCOORD | GL_TEXTURE_WRAP_S | GL_TEXTURE_WRAP_T,
                     (u8 *)textures[i]);
    }
    glMatrixMode(GL_TEXTURE);
    glLoadIdentity();
    glMatrixMode(GL_PROJECTION);
    glLoadIdentity();
    gluPerspective(55, 256.0 / 192.0, 0.1, 20);
    for (int i = 0; i <= GRID; i++) places[i] = floattov16(-2.0) + i * (floattov16(4.0) / GRID);

    setUpSubScreen();

    startSound();
    irqSet(IRQ_HBLANK, onHBlank);
    irqEnable(IRQ_HBLANK);

    for (int time = 0;; time++) {
        shapeLandscape(time);
        moveSprites(time);
        drawScene(time, textureIds);

        // Busy until this frame's picture is swapped in, at the start of the next VBlank
        while (REG_VCOUNT >= 192) churn();
        while (REG_VCOUNT < 192) churn();

        frame = time;
        REG_BG3HOFS_SUB = time >> 2;
        REG_BG1VOFS_SUB = sinLerp(time * 40) >> 10;
        oamUpdate(&oamSub);
    }
}
