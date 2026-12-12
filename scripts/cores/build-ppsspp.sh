#!/usr/bin/env bash
# Builds EmulatorJS's copy of PPSSPP for the browser as far as its bitcode and FFmpeg's libraries, following its own
# libretro/emscripten/build_emscripten.sh, adapted for macOS. What it leaves in the work folder, under
# ppsspp/core/libretro/emscripten/build, is what RetroArch (with ppsspp_libretro.retroarch.patch) is linked with.
# That link isn't scripted here: its options weren't recorded when ppsspp_libretro.zip was built. After it,
# src/assets/cores/ppsspp_libretro.finish.py makes two changes to the emulator's script.
# Needs git and make on PATH. See common.sh for the rest.
set -euo pipefail
# shellcheck source=scripts/cores/common.sh
. "$(dirname "$0")/common.sh"

ppsspp_commit=fa917ebd212e083912d742c830eecb242b6a98ae

need git make
use_emscripten

# Its patch reaches into one of its submodules, so it's applied once they're there; the sources are made again when
# the patch isn't the one they were patched with
src=$work/ppsspp/core
patch_stamp=$(shasum -a 256 < "$patches/ppsspp_libretro.patch")
if [ -d "$src" ] && [ "$(cat "$src/.cores-build-patched" 2> /dev/null)" != "$patch_stamp" ]; then
  rm -rf "${src:?}"
fi
sources "$src" https://github.com/EmulatorJS/ppsspp.git "$ppsspp_commit"
cd "$src"

echo "== submodules"
for module in libretro/libretro-common ffmpeg ext/armips ext/glslang ext/SPIRV-Cross ext/rapidjson ext/miniupnp \
              ext/zstd ext/cpu_features ext/rcheevos ext/naett ext/libchdr ext/OpenXR-SDK ext/lua ext/freetype \
              ext/nanosvg ext/aemu_postoffice ext/discord-rpc ext/libadrenotools; do
  git submodule update --init --recursive --depth 1 "$module" > /dev/null 2>&1 || echo "submodule failed: $module"
done

if [ ! -f .cores-build-patched ]; then
  patch -s -p1 < "$patches/ppsspp_libretro.patch"
  echo "$patch_stamp" > .cores-build-patched
fi

echo "== ffmpeg"
cd ffmpeg
cp ../libretro/emscripten/linux_wasm32.sh ./
# Its script asks nproc how many jobs to run, which macOS doesn't have
JOBS=$jobs bash -c 'nproc() { echo "$JOBS"; }; export -f nproc; bash linux_wasm32.sh' > ../ffmpeg-build.log 2>&1 \
  || { echo "ffmpeg failed"; tail -20 ../ffmpeg-build.log; exit 1; }
cd ..

echo "== what EmulatorJS's build script changes"
sed -i.bak 's|return getauxval(hwcap_type);|return 1;|g; s|#include <sys/auxv.h>||g' ext/cpu_features/src/hwcaps.c
sed -i.bak 's|#ifndef __linux__|#ifdef SO_NOSIGPIPE|g' ext/aemu_postoffice/client/sock_impl_linux.c
if [ ! -d ext/armips/ext/filesystem/include ]; then
  git clone -q --depth 1 https://github.com/gulrak/filesystem.git ext/armips/ext/filesystem.new
  mv ext/armips/ext/filesystem ext/armips/ext/filesystem.old 2> /dev/null || true
  mv ext/armips/ext/filesystem.new ext/armips/ext/filesystem
fi

echo "== core"
cd libretro
emmake make platform=emscripten -j"$jobs" > ../core-build.log 2>&1 \
  || { echo "core failed"; grep "error:" ../core-build.log | sort | uniq -c | head -20; exit 1; }
mkdir -p emscripten/build
cp ./*.bc emscripten/build/
cp ../ffmpeg/linux/wasm32/lib/*.a emscripten/build/
echo "built $src/libretro/emscripten/build"
