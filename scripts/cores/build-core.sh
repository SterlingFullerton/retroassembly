#!/usr/bin/env bash
# Builds emulators this fork ships as libretro has them, with this fork's patches, for the browser:
# `build-core.sh <core>...`, each of mupen64plus_next, desmume, desmume2015, melonds. Each becomes
# <core>_libretro.zip, holding cores/<core>_libretro.js and .wasm.
# Needs git, make and zip on PATH. See common.sh for the rest.
set -euo pipefail
# shellcheck source=scripts/cores/common.sh
. "$(dirname "$0")/common.sh"

# Each core's repository, commit, its own patch and RetroArch's for it
core_source() {
  case $1 in
    mupen64plus_next)
      echo https://github.com/libretro/mupen64plus-libretro-nx.git f275caf4b2bfa1e6d1c51636746ea793f3d80320 \
        mupen64plus_next_libretro.patch mupen64plus_next_libretro.retroarch.patch ;;
    desmume)
      echo https://github.com/libretro/desmume.git 95b4d798731caa809125b6c3c11d17cc332ff6ef \
        desmume_libretro.patch desmume2015_libretro.retroarch.patch ;;
    desmume2015)
      echo https://github.com/libretro/desmume2015.git 422b688009ccb9f2917c086a8fe79c8cecb030ae \
        desmume2015_libretro.patch desmume2015_libretro.retroarch.patch ;;
    melonds)
      echo https://github.com/libretro/melonDS.git 4081e8358e66f1ea11879560be6b813dfeaab75a \
        melonds_libretro.patch desmume2015_libretro.retroarch.patch ;;
    *) return 1 ;;
  esac
}

[ $# -gt 0 ] || { echo "usage: $0 <core>..."; exit 1; }
for core in "$@"; do
  core_source "$core" > /dev/null \
    || { echo "unknown core $core: mupen64plus_next, desmume, desmume2015 or melonds"; exit 1; }
done

need git make zip
use_emscripten

for core in "$@"; do
  read -r url commit patch retroarch_patch <<< "$(core_source "$core")"
  src=$work/$core/core
  ra=$work/$core/retroarch
  sources "$src" "$url" "$commit" "$patch"
  retroarch "$ra" "$retroarch_patch"

  # The core as bitcode, from wherever its libretro Makefile is
  cd "$src"
  if [ -e desmume/src/frontend/libretro/Makefile.libretro ]; then
    cd desmume/src/frontend/libretro
    emmake make -f Makefile.libretro platform=emscripten -j"$jobs"
  elif [ -e desmume/Makefile.libretro ]; then
    cd desmume
    emmake make -f Makefile.libretro platform=emscripten -j"$jobs"
  elif [ -e Makefile.libretro ]; then
    emmake make -f Makefile.libretro platform=emscripten -j"$jobs"
  else
    emmake make platform=emscripten -j"$jobs"
  fi
  bitcode=$(pwd)

  # RetroArch with the core
  options=()
  if [ "$core" = mupen64plus_next ]; then
    options=(ASYNC=1 EXIT_RUNTIME=1 ASYNCIFY_STACK_SIZE=131072 STACK_SIZE=8388608 INITIAL_HEAP=268435456 HAVE_OPENGLES3=1)
  fi
  stage=$work/$core/zip
  cd "$ra"
  git clean -q -fdx -e .cores-build-stamp
  cp "$bitcode"/*.bc libretro_emscripten.bc
  emmake make -f Makefile.emscripten LIBRETRO="$core" ${options[@]+"${options[@]}"} -j"$jobs" all
  mkdir -p "$stage/cores"
  mv "${core}_libretro.js" "${core}_libretro.wasm" "$stage/cores/"
  pack "$core" "$stage" "cores/${core}_libretro.js" "cores/${core}_libretro.wasm"
done
