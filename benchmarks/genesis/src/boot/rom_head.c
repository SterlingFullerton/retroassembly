// The cartridge header of the Genesis / Mega Drive stress test: no save RAM, every region, one controller
#include "genesis.h"

__attribute__((externally_visible))
const ROMHeader rom_header = {
    "SEGA MEGA DRIVE ",
    "RETROASSEMBLY   ",
    "RETROASSEMBLY STRESS TEST                       ",
    "RETROASSEMBLY STRESS TEST                       ",
    "GM 00000000-00",
    0x0000,
    "J               ",
    0x00000000,
    0x000FFFFF,
    0x00FF0000,
    0x00FFFFFF,
    "  ",
    0x2020,
    0x20202020,
    0x20202020,
    "            ",
    "                                        ",
    "JUE             "
};
