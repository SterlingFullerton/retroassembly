#!/usr/bin/env bash
# Builds Gambatte for the browser with its link cable bridged to JavaScript, so two Game Boys, each its own emulator,
# can play linked: gambattelink_libretro.zip, holding cores/gambattelink_libretro.js and .wasm.
# Needs git, make and zip on PATH. See common.sh for the rest.
set -euo pipefail
# shellcheck source=scripts/cores/common.sh
. "$(dirname "$0")/common.sh"

gambatte_commit=b14881d382d251c75dcf465ccc9e0f1e1bb39ca9

need git make zip
use_emscripten

# RetroArch, with the patch the browser's DS emulators use and the netpacket bridge
ra=$work/gambattelink/retroarch
retroarch "$ra" desmume2015_libretro.retroarch.patch netpacket.retroarch.patch

# Gambatte, with the link cable for the browser
src=$work/gambattelink/core
sources "$src" https://github.com/libretro/gambatte-libretro.git "$gambatte_commit" gambattelink_libretro.patch

# The core as a static library: the serial code of its network link (HAVE_NETWORK) without the sockets
(cd "$src" && emmake make -f Makefile.libretro platform=emscripten HAVE_WEB_LINK=1 -j"$jobs")

# RetroArch with the core, built with Asyncify: a console that clocked a transfer sleeps, inside its frame, until the
# other's byte arrives, which lets the page deliver it
stage=$work/gambattelink/zip
cd "$ra"
git clean -q -fdx -e .cores-build-stamp
cp "$src/gambatte_libretro_emscripten.bc" libretro_emscripten.bc
emmake make -f Makefile.emscripten LIBRETRO=gambattelink ASYNC=1 ASYNCIFY_STACK_SIZE=131072 -j"$jobs" all
mkdir -p "$stage/cores"
mv gambattelink_libretro.js gambattelink_libretro.wasm "$stage/cores/"
pack gambattelink "$stage" cores/gambattelink_libretro.js cores/gambattelink_libretro.wasm
