#!/bin/sh
# Lays out a UMD disc image around the built program, as PPSSPP boots a game from the app's library: the program as
# PSP_GAME/SYSDIR/EBOOT.BIN, an unencrypted PRX, which PPSSPP runs as it is. PARAM.SFO leaves out MEMSIZE: the app's
# PPSSPP crashes or hangs starting a disc that asks for the larger memory
set -e
rm -rf build/iso stress.iso
mkdir -p build/iso/PSP_GAME/SYSDIR
cp stress.prx build/iso/PSP_GAME/SYSDIR/EBOOT.BIN
mksfoex -s DISC_ID=RASP00001 -s CATEGORY=UG -s DISC_VERSION=1.00 "RetroAssembly PSP Stress Test" build/iso/PSP_GAME/PARAM.SFO
printf 'RASP-00001|0000000000000000|0001|G' > build/iso/UMD_DATA.BIN
xorriso -as mkisofs -quiet -N -sysid "PSP GAME" -V "RA_PSP_STRESS" -o stress.iso build/iso 2>/dev/null
